import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, stat, unlink } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { Readable } from "node:stream";
import { env } from "@/lib/env";

/**
 * Private file storage (upload-hardening). Files live OUTSIDE the web root, under a name made of 32
 * random hex characters. No user input ever becomes part of a path. Files are never executed,
 * unpacked or rendered by the store.
 */
// 10 MiB: also the default request-body limit of Next.js when a proxy runs; larger files need
// object storage (not built yet — see the module report).
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const KEY_RE = /^[0-9a-f]{32}$/;

export function storageRoot(): string {
  const root = resolve(String(env()["STORAGE_DIR"] ?? "./storage"), "digital");
  const fromPublic = relative(resolve("public"), root);
  if (fromPublic === "" || (!fromPublic.startsWith("..") && !isAbsolute(fromPublic))) throw new Error("STORAGE_DIR must not be inside public/");
  return root;
}

function pathFor(key: string): string {
  if (!KEY_RE.test(key)) throw new Error("invalid storage key");
  return join(storageRoot(), key);
}

export async function storeFile(bytes: Uint8Array): Promise<{ storageKey: string; sha256: string }> {
  await mkdir(storageRoot(), { recursive: true, mode: 0o700 });
  const storageKey = randomBytes(16).toString("hex");
  const fh = await open(pathFor(storageKey), "wx", 0o600);
  try {
    await fh.writeFile(bytes);
  } finally {
    await fh.close();
  }
  return { storageKey, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export async function removeFile(key: string): Promise<void> {
  await unlink(pathFor(key)).catch(() => undefined);
}

export async function fileStream(key: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number } | null> {
  const p = pathFor(key);
  const st = await stat(p).catch(() => null);
  if (!st?.isFile()) return null;
  return { stream: Readable.toWeb(createReadStream(p)) as ReadableStream<Uint8Array>, size: st.size };
}

/* ---------------------------------------------------------------- file types */

type Kind = { ext: string; mime: string; exts: readonly string[] };
const KINDS: readonly (Kind & { test: (b: Uint8Array) => boolean })[] = [
  { ext: "pdf", mime: "application/pdf", exts: ["pdf"], test: (b) => ascii(b, 0, "%PDF-") },
  { ext: "epub", mime: "application/epub+zip", exts: ["epub"], test: (b) => ascii(b, 0, "PK\u0003\u0004") && ascii(b, 30, "mimetypeapplication/epub+zip") },
  { ext: "zip", mime: "application/zip", exts: ["zip"], test: (b) => ascii(b, 0, "PK\u0003\u0004") },
  { ext: "mp3", mime: "audio/mpeg", exts: ["mp3"], test: (b) => ascii(b, 0, "ID3") || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0) },
  { ext: "mp4", mime: "video/mp4", exts: ["mp4", "m4v"], test: (b) => ascii(b, 4, "ftyp") },
  { ext: "png", mime: "image/png", exts: ["png"], test: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x) },
  { ext: "jpg", mime: "image/jpeg", exts: ["jpg", "jpeg"], test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
];

function ascii(b: Uint8Array, at: number, s: string): boolean {
  for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
  return true;
}

/**
 * The file must be one of the allowed types by its BYTES, and its extension must agree.
 * Returns the detected type and a safe display name, or null.
 */
export function inspectUpload(originalName: string, bytes: Uint8Array): { mime: string; fileName: string } | null {
  const kind = KINDS.find((k) => k.test(bytes));
  if (!kind) return null;
  const ext = originalName.includes(".") ? originalName.slice(originalName.lastIndexOf(".") + 1).toLowerCase() : "";
  if (!kind.exts.includes(ext)) return null;
  const base = originalName
    .slice(0, originalName.lastIndexOf("."))
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ._-]/g, "")
    .replace(/\.+/g, ".")
    .replace(/^[ .-]+/, "")
    .trim()
    .slice(0, 80);
  return { mime: kind.mime, fileName: `${base || "download"}.${kind.ext}` };
}
