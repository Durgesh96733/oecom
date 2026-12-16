import { gunzipSync } from "node:zlib";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ArchiveError, readTar } from "./tar.js";
import { quoteUntrusted } from "../fs-safe/display.js";
import { TEMPLATE_LIMITS, TemplateError, validateTemplateFiles, type TemplateFile, type ValidatedTemplate } from "./validate.js";

/* ------------------------------------------------------------------ spec parsing */

export type TemplateSpec =
  | { source: "builtin"; id: string }
  | { source: "path"; localPath: string }
  | { source: "github"; owner: string; repo: string; commit: string };

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const SHA_RE = /^[0-9a-f]{40}$/;
const BUILTIN_RE = /^[a-z][a-z0-9-]{1,40}$/;

/**
 * Accepted forms:
 *   atelier                                   builtin
 *   ./my-template  |  /abs/path               local path
 *   github:owner/repo#<40-hex commit sha>     GitHub, pinned
 *   https://github.com/owner/repo/tree/<sha>  GitHub, pinned
 * Branch names and tags are refused: they can move after you review them.
 */
export function parseTemplateSpec(spec: string): TemplateSpec {
  const s = spec.trim();
  if (s.length === 0 || s.length > 300) throw new TemplateError(["template reference is empty or too long"]);
  let m = /^github:([^/#]+)\/([^/#]+)#(.+)$/.exec(s);
  if (!m) m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/?#]+)\/?$/.exec(s);
  if (m) {
    const [, owner = "", repo = "", ref = ""] = m;
    if (!OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === "." || repo === "..") throw new TemplateError(["invalid GitHub owner or repository name"]);
    if (!SHA_RE.test(ref)) throw new TemplateError([`${quoteUntrusted(ref, 50)} is not a full 40-character commit SHA. Pin the template to a commit so it cannot change after you review it.`]);
    return { source: "github", owner, repo, commit: ref };
  }
  if (/^github:/i.test(s)) throw new TemplateError(["GitHub templates must be written as github:owner/repo#<40-character commit SHA>"]);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) throw new TemplateError(["only github.com templates are supported for remote URLs"]);
  if (s.startsWith(".") || s.startsWith("/") || /^[A-Za-z]:[\\/]/.test(s) || s.includes("/") || s.includes("\\")) return { source: "path", localPath: s };
  if (BUILTIN_RE.test(s)) return { source: "builtin", id: s };
  throw new TemplateError([`unknown template ${quoteUntrusted(s, 50)}`]);
}

/* ------------------------------------------------------------------ local folder */

/** Reads a local template folder without following any link. Hard limits apply while walking. */
export async function loadTemplateFromPath(dir: string): Promise<ValidatedTemplate> {
  const root = resolve(dir);
  const rootStat = await lstat(root).catch(() => null);
  if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) throw new TemplateError([`${dir} is not a folder`]);
  const files: TemplateFile[] = [];
  let total = 0;
  const walk = async (abs: string, rel: string, depth: number): Promise<void> => {
    if (depth > 8) throw new TemplateError([`${rel}: folders nested too deep`]);
    for (const e of (await readdir(abs, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      const st = await lstat(join(abs, e.name));
      if (st.isSymbolicLink()) throw new TemplateError([`${relPath}: symlinks are not allowed in templates`]);
      if (st.isDirectory()) {
        await walk(join(abs, e.name), relPath, depth + 1);
        continue;
      }
      if (!st.isFile()) throw new TemplateError([`${relPath}: only regular files are allowed`]);
      if (st.nlink > 1) throw new TemplateError([`${relPath}: hard-linked files are not allowed`]);
      if (files.length >= TEMPLATE_LIMITS.maxFiles) throw new TemplateError([`more than ${TEMPLATE_LIMITS.maxFiles} files`]);
      if (st.size > TEMPLATE_LIMITS.maxFileBytes) throw new TemplateError([`${relPath}: file too large`]);
      total += st.size;
      if (total > TEMPLATE_LIMITS.maxTotalBytes) throw new TemplateError(["template is too large"]);
      // Re-check after opening: O_NOFOLLOW refuses a symlink swapped in after lstat (where the OS
      // supports it), and the opened file must still be the same regular file (red-team finding).
      const fh = await open(join(abs, e.name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const st2 = await fh.stat();
        if (!st2.isFile() || st2.ino !== st.ino || st2.dev !== st.dev || st2.size > TEMPLATE_LIMITS.maxFileBytes) {
          throw new TemplateError([`${relPath}: file changed while it was being read`]);
        }
        files.push({ path: relPath, bytes: await fh.readFile() });
      } finally {
        await fh.close();
      }
    }
  };
  await walk(root, "", 0);
  return validateTemplateFiles(files);
}

/* ------------------------------------------------------------------ GitHub @ commit */

export const ALLOWED_TEMPLATE_HOSTS: ReadonlySet<string> = new Set(["codeload.github.com"]);
export const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UNPACKED_BYTES = 12 * 1024 * 1024;
export const FETCH_TIMEOUT_MS = 20_000;

export type FetchLike = (url: string, init: { redirect: "manual"; signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>;

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > max) throw new TemplateError(["template download is too large"]);
  if (!res.body) throw new TemplateError(["empty response"]);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) {
      await reader.cancel();
      throw new TemplateError(["template download is too large"]);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Downloads https://codeload.github.com/<owner>/<repo>/tar.gz/<sha> with: host allowlist,
 * HTTPS only, NO redirects followed, timeout, byte cap, gunzip output cap (zip-bomb guard),
 * fail-closed tar reader, single top-level folder stripped, then full template validation.
 */
export async function loadTemplateFromGitHub(
  spec: { owner: string; repo: string; commit: string },
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<ValidatedTemplate> {
  const url = new URL(`https://codeload.github.com/${encodeURIComponent(spec.owner)}/${encodeURIComponent(spec.repo)}/tar.gz/${spec.commit}`);
  if (url.protocol !== "https:" || !ALLOWED_TEMPLATE_HOSTS.has(url.hostname)) throw new TemplateError(["template host not allowed"]);
  let res: Response;
  try {
    res = await fetchImpl(url.href, { redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { "user-agent": "create-oecom-store" } });
  } catch {
    throw new TemplateError(["could not download the template (network error or timeout)"]);
  }
  if (res.status !== 200) throw new TemplateError([`template download failed with HTTP ${res.status} (redirects are not followed)`]);
  const gz = await readCapped(res, MAX_DOWNLOAD_BYTES);
  let tarBytes: Uint8Array;
  try {
    tarBytes = gunzipSync(gz, { maxOutputLength: MAX_UNPACKED_BYTES });
  } catch {
    throw new TemplateError(["template archive is corrupt or unpacks to more than the size limit"]);
  }
  let entries;
  try {
    entries = readTar(tarBytes, { maxEntries: 1_000, maxFileBytes: TEMPLATE_LIMITS.maxFileBytes, maxTotalBytes: TEMPLATE_LIMITS.maxTotalBytes });
  } catch (e) {
    throw new TemplateError([e instanceof ArchiveError ? `archive rejected: ${e.message}` : "archive rejected"]);
  }
  return validateTemplateFiles(stripTopFolder(entries));
}

/** GitHub archives wrap everything in "<owner>-<repo>-<sha7>/". Require exactly one such folder. */
export function stripTopFolder(entries: readonly TemplateFile[]): TemplateFile[] {
  const tops = new Set(entries.map((e) => e.path.split("/")[0]));
  if (tops.size !== 1) throw new TemplateError(["archive must contain exactly one top-level folder"]);
  return entries.map((e) => {
    const idx = e.path.indexOf("/");
    if (idx < 0) throw new TemplateError(["file outside the top-level folder"]);
    return { path: e.path.slice(idx + 1), bytes: e.bytes };
  });
}
