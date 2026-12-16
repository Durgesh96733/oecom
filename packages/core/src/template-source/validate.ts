import { createHash } from "node:crypto";
import { parseUntrustedJson } from "../config/safeJson.js";
import { assertSafeRelPath, collisionKey, UnsafePathError } from "../fs-safe/paths.js";
import { quoteUntrusted } from "../fs-safe/display.js";
import { formatAjvErrors, validateTemplateJson } from "../schemas.js";

export class TemplateError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join("\n"));
    this.name = "TemplateError";
  }
}

export interface TemplateFile {
  path: string;
  bytes: Uint8Array;
}

export interface TemplateManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  description: string;
  supports: Record<string, string[]>;
  tokens: Record<string, string>;
  layoutVariants: Record<string, string>;
  stylesheets?: string[];
  fonts?: string[];
  preview: string;
}

export interface ValidatedTemplate {
  manifest: TemplateManifest;
  files: TemplateFile[];
  totalBytes: number;
  /** sha256 over the sorted (path, bytes) set; stored in store.config.json. */
  integrity: string;
}

export const TEMPLATE_LIMITS = { maxFiles: 300, maxFileBytes: 2 * 1024 * 1024, maxTotalBytes: 5 * 1024 * 1024 };

type Kind = "json" | "css" | "text" | "png" | "jpeg" | "webp" | "avif" | "woff2";

/** Decision D4: the ONLY file types a custom template may contain. No JS/TS/TSX/HTML/SVG/MJS, no dotfiles. */
function kindOf(path: string): Kind | null {
  const base = path.split("/").pop() ?? "";
  if (path === "template.json") return "json";
  if (/^(README|LICENSE|CHANGELOG)(\.md|\.txt)?$/i.test(base)) return "text";
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1).toLowerCase() : "";
  switch (ext) {
    case "css": return "css";
    case "png": return "png";
    case "jpg":
    case "jpeg": return "jpeg";
    case "webp": return "webp";
    case "avif": return "avif";
    case "woff2": return "woff2";
    default: return null;
  }
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

function magicOk(kind: Kind, b: Uint8Array): boolean {
  switch (kind) {
    case "png": return startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "jpeg": return startsWith(b, [0xff, 0xd8, 0xff]);
    case "webp": return startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WEBP"), 8);
    case "avif": return startsWith(b, ascii("ftyp"), 4) && (startsWith(b, ascii("avif"), 8) || startsWith(b, ascii("avis"), 8));
    case "woff2": return startsWith(b, ascii("wOF2"));
    default: return true;
  }
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/**
 * CSS is data for the browser, but it can still load remote resources or abuse legacy engines.
 * Refuse @import, any url() that is not a relative path inside the template, javascript: and
 * legacy script hooks. The generated store's CSP is a second layer (img-src/font-src 'self').
 */
function cssProblems(path: string, css: string): string[] {
  const p: string[] = [];
  const lower = css.toLowerCase();
  if (lower.includes("@import")) p.push(`${path}: @import is not allowed`);
  if (/expression\s*\(|javascript:|vbscript:|-moz-binding|behavior\s*:/i.test(css)) p.push(`${path}: script-like CSS is not allowed`);
  if (lower.includes("\\")) p.push(`${path}: CSS escapes are not allowed (they can hide forbidden syntax)`);
  // Catches absolute / protocol-relative URLs in any form, including image-set("https://...") strings.
  if (lower.includes("//") || lower.includes("data:") || lower.includes("blob:")) p.push(`${path}: absolute, data: or blob: URLs are not allowed`);
  // Linear-time pattern (no nested or overlapping quantifiers); quotes and spaces trimmed in code.
  for (const m of css.matchAll(/url\(([^)]*)\)/gi)) {
    const target = (m[1] ?? "").trim().replace(/^(['"])(.*)\1$/s, "$2").trim();
    try {
      if (target.startsWith("#")) continue;
      assertSafeRelPath(target.replace(/^\.\//, ""));
    } catch {
      p.push(`${path}: url(${quoteUntrusted(target, 60)}) must be a relative path inside the template`);
    }
  }
  return p;
}

export function computeIntegrity(files: readonly TemplateFile[]): string {
  const h = createHash("sha256");
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    h.update(f.path);
    h.update("\0");
    h.update(String(f.bytes.byteLength));
    h.update("\0");
    h.update(f.bytes);
  }
  return `sha256-${h.digest("base64")}`;
}

/** Validates a full in-memory file set. Never writes anything. */
export function validateTemplateFiles(input: readonly TemplateFile[]): ValidatedTemplate {
  const problems: string[] = [];
  if (input.length > TEMPLATE_LIMITS.maxFiles) throw new TemplateError([`more than ${TEMPLATE_LIMITS.maxFiles} files`]);
  const files: TemplateFile[] = [];
  const keys = new Set<string>();
  let total = 0;
  for (const f of input) {
    let path: string;
    try {
      path = assertSafeRelPath(f.path);
    } catch (e) {
      problems.push(e instanceof UnsafePathError ? e.message : "bad path");
      continue;
    }
    if (path.split("/").some((s) => s.startsWith("."))) {
      problems.push(`${path}: hidden files are not allowed`);
      continue;
    }
    const key = collisionKey(path);
    if (keys.has(key)) problems.push(`${path}: duplicate path`);
    keys.add(key);
    const kind = kindOf(path);
    if (!kind) {
      problems.push(`${path}: file type not allowed in a template (allowed: template.json, .css, .png, .jpg, .webp, .avif, .woff2, README/LICENSE)`);
      continue;
    }
    if (f.bytes.byteLength > TEMPLATE_LIMITS.maxFileBytes) problems.push(`${path}: larger than ${TEMPLATE_LIMITS.maxFileBytes} bytes`);
    total += f.bytes.byteLength;
    if (!magicOk(kind, f.bytes)) problems.push(`${path}: content does not match its .${path.split(".").pop() ?? ""} extension`);
    if (kind === "css" || kind === "text" || kind === "json") {
      let text = "";
      try {
        text = utf8.decode(f.bytes);
      } catch {
        problems.push(`${path}: not valid UTF-8 text`);
      }
      if (text.includes("\0")) problems.push(`${path}: contains NUL bytes`);
      if (kind === "css") problems.push(...cssProblems(path, text));
    }
    files.push({ path, bytes: f.bytes });
  }
  if (total > TEMPLATE_LIMITS.maxTotalBytes) problems.push(`template is larger than ${TEMPLATE_LIMITS.maxTotalBytes} bytes in total`);

  const manifestFile = files.find((f) => f.path === "template.json");
  let manifest: TemplateManifest | null = null;
  if (!manifestFile) problems.push("template.json is missing at the template root");
  else {
    try {
      const data = parseUntrustedJson(manifestFile.bytes);
      if (!validateTemplateJson(data)) problems.push(...formatAjvErrors(validateTemplateJson.errors).map((e) => `template.json ${e}`));
      else manifest = data as unknown as TemplateManifest;
    } catch (e) {
      problems.push(`template.json: ${e instanceof Error ? e.message : "invalid"}`);
    }
  }
  if (manifest) {
    const has = new Set(files.map((f) => f.path));
    // url() targets resolve relative to the stylesheet (as the bundler and browser do) and must exist,
    // otherwise the generated store would fail to build.
    for (const f of files.filter((x) => x.path.endsWith(".css"))) {
      const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/") + 1) : "";
      for (const m of new TextDecoder().decode(f.bytes).matchAll(/url\(([^)]*)\)/gi)) {
        const target = (m[1] ?? "").trim().replace(/^(['"])(.*)\1$/s, "$2").trim().replace(/^\.\//, "");
        if (target.startsWith("#") || target === "") continue;
        if (!has.has(dir + target)) problems.push(`${f.path}: url(${quoteUntrusted(target, 60)}) points to a file that is not in the template`);
      }
    }
    for (const ref of [manifest.preview, ...(manifest.stylesheets ?? []), ...(manifest.fonts ?? [])]) {
      if (!has.has(ref)) problems.push(`template.json references missing file ${ref}`);
    }
  }
  if (problems.length || !manifest) throw new TemplateError(problems);
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { manifest, files, totalBytes: total, integrity: computeIntegrity(files) };
}

/** Human-readable summary shown before the user confirms a custom template. */
export function summarizeTemplate(t: ValidatedTemplate): string {
  const lines = [`Template "${t.manifest.name}" (${t.manifest.id} ${t.manifest.version}) — ${t.files.length} files, ${(t.totalBytes / 1024).toFixed(1)} KiB`];
  for (const f of t.files) lines.push(`  ${f.path}  (${f.bytes.byteLength} B)`);
  lines.push(`  integrity ${t.integrity}`);
  return lines.join("\n");
}
