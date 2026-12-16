import { isAbsolute, relative, resolve, sep } from "node:path";
import { quoteUntrusted } from "./display.js";

export class UnsafePathError extends Error {
  constructor(public readonly path: string, reason: string) {
    super(`unsafe path ${quoteUntrusted(path)}: ${reason}`);
    this.name = "UnsafePathError";
  }
}

export const MAX_PATH_LENGTH = 200;
export const MAX_PATH_DEPTH = 12;

// Allowlist of segment characters. Brackets and parentheses are needed for Next.js routes
// ([id], (admin)); everything else (spaces, quotes, $, `, ;, :, \, ~, %, NUL...) is refused.
const SEGMENT_RE = /^[A-Za-z0-9._\-[\]()@+]+$/;
// Windows reserved device names, with or without an extension, any case.
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\..*)?$/i;

/**
 * Validates a path that came from untrusted data (template archive, manifest, config) and
 * returns it in canonical POSIX form. Refuses:
 * absolute paths, drive letters and NTFS streams (':'), backslashes, '.' / '..' / empty segments,
 * Windows reserved names, segments ending in '.' or ' ', non-allowlisted characters, and
 * anything too long or too deep. Only the canonical form returned here may be used.
 */
export function assertSafeRelPath(p: unknown): string {
  if (typeof p !== "string") throw new UnsafePathError(String(p), "not a string");
  if (p.length === 0 || p.length > MAX_PATH_LENGTH) throw new UnsafePathError(p, "empty or too long");
  if (p.normalize("NFC") !== p) throw new UnsafePathError(p, "not NFC-normalized");
  if (p.startsWith("/") || p.includes("\\") || p.includes(":") || p.includes("\0")) throw new UnsafePathError(p, "absolute, backslash, colon or NUL");
  const segs = p.split("/");
  if (segs.length > MAX_PATH_DEPTH) throw new UnsafePathError(p, "too deep");
  for (const s of segs) {
    if (s === "" || s === "." || s === "..") throw new UnsafePathError(p, "empty, '.' or '..' segment");
    if (!SEGMENT_RE.test(s)) throw new UnsafePathError(p, "contains characters that are not allowed");
    if (WINDOWS_RESERVED_RE.test(s)) throw new UnsafePathError(p, "Windows reserved name");
    if (s.endsWith(".")) throw new UnsafePathError(p, "segment ends with '.'");
  }
  return segs.join("/");
}

/**
 * Joins a validated relative path onto root and proves the result stays inside root.
 * Belt and braces: assertSafeRelPath already makes escape impossible lexically; this re-checks
 * after the platform's own resolution.
 */
export function resolveInside(root: string, relPath: string): string {
  const safe = assertSafeRelPath(relPath);
  const absRoot = resolve(root);
  const abs = resolve(absRoot, ...safe.split("/"));
  const rel = relative(absRoot, abs);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel) || rel.split(sep).includes("..")) {
    throw new UnsafePathError(relPath, "resolves outside the target directory");
  }
  return abs;
}

/** Case-insensitive key used to detect collisions on case-insensitive filesystems (Windows, macOS default). */
export const collisionKey = (p: string): string => p.normalize("NFC").toLowerCase();
