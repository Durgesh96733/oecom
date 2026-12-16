import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath } from "node:fs/promises";
import { dirname, relative, resolve, sep, isAbsolute } from "node:path";
import { assertSafeRelPath, collisionKey, resolveInside, UnsafePathError } from "./paths.js";

export interface PlannedFile {
  path: string;
  content: Uint8Array | string;
}

export interface WritePlan {
  root: string;
  files: { path: string; bytes: Uint8Array }[];
  totalBytes: number;
}

export interface WriteLimits {
  maxFiles: number;
  maxTotalBytes: number;
  maxFileBytes: number;
}

export const DEFAULT_WRITE_LIMITS: WriteLimits = { maxFiles: 2_000, maxTotalBytes: 50 * 1024 * 1024, maxFileBytes: 5 * 1024 * 1024 };

/**
 * Computes everything that will be written BEFORE touching the disk, so the user can be shown
 * a summary and the whole set can be refused at once. Detects duplicates (case-insensitive),
 * file-vs-directory clashes, and limit violations.
 */
export function createWritePlan(root: string, input: readonly PlannedFile[], limits: WriteLimits = DEFAULT_WRITE_LIMITS): WritePlan {
  if (input.length > limits.maxFiles) throw new UnsafePathError(root, `more than ${limits.maxFiles} files`);
  const seen = new Set<string>();
  const dirs = new Set<string>();
  const files: { path: string; bytes: Uint8Array }[] = [];
  let total = 0;
  for (const f of input) {
    const p = assertSafeRelPath(f.path);
    resolveInside(root, p);
    const key = collisionKey(p);
    if (seen.has(key)) throw new UnsafePathError(p, "duplicate path (case-insensitive)");
    seen.add(key);
    const bytes = typeof f.content === "string" ? new TextEncoder().encode(f.content) : f.content;
    if (bytes.byteLength > limits.maxFileBytes) throw new UnsafePathError(p, "file too large");
    total += bytes.byteLength;
    if (total > limits.maxTotalBytes) throw new UnsafePathError(p, "total size limit exceeded");
    const parts = key.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
    files.push({ path: p, bytes });
  }
  for (const key of seen) if (dirs.has(key)) throw new UnsafePathError(key, "path is both a file and a directory");
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { root: resolve(root), files, totalBytes: total };
}

function insideOrEqual(realRoot: string, p: string): boolean {
  const rel = relative(realRoot, p);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel) && !rel.split(sep).includes(".."));
}

/**
 * Executes a plan into a NEW or EMPTY directory only (never overwrites).
 * - every parent directory is created step by step and lstat-checked: an existing symlink aborts
 * - files are opened with O_CREAT|O_EXCL (+ O_NOFOLLOW where the platform has it), so an existing
 *   file or a planted symlink at the final path makes the write fail instead of being followed
 * - the realpath of each parent is re-checked to be inside the real root
 * Residual risk (documented): a local attacker racing the generator inside the target directory.
 */
export async function executeWritePlan(plan: WritePlan): Promise<string[]> {
  const rootStat = await lstat(plan.root).catch(() => null);
  if (rootStat) {
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new UnsafePathError(plan.root, "target exists and is not a plain directory");
    if ((await readdir(plan.root)).length > 0) throw new UnsafePathError(plan.root, "target directory is not empty");
  } else {
    await mkdir(plan.root, { recursive: true });
  }
  const realRoot = await realpath(plan.root);
  const written: string[] = [];
  const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
  for (const f of plan.files) {
    const segs = f.path.split("/");
    let cur = realRoot;
    for (const s of segs.slice(0, -1)) {
      cur = resolve(cur, s);
      const st = await lstat(cur).catch(() => null);
      if (st?.isSymbolicLink()) throw new UnsafePathError(f.path, "a parent directory is a symlink");
      if (st && !st.isDirectory()) throw new UnsafePathError(f.path, "a parent path is not a directory");
      if (!st) await mkdir(cur);
    }
    const parentReal = await realpath(dirname(resolve(realRoot, ...segs)));
    if (!insideOrEqual(realRoot, parentReal)) throw new UnsafePathError(f.path, "escaped the target directory");
    const target = resolve(parentReal, segs[segs.length - 1] as string);
    const fh = await open(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NOFOLLOW, 0o644);
    try {
      await fh.writeFile(f.bytes);
    } finally {
      await fh.close();
    }
    written.push(f.path);
  }
  return written;
}
