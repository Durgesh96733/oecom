/**
 * Minimal, fail-closed, in-memory reader for the ustar archives GitHub serves.
 *
 * Why not node-tar: we never extract an archive to disk. We only need the file list and bytes,
 * and we want to REJECT anything unusual rather than support it. This reader accepts exactly:
 *   '0' / NUL regular files, '5' directories (ignored), 'g' pax global header (ignored),
 *   'x' pax per-file header with only the keys listed in PAX_ALLOWED.
 * Everything else (symlinks, hardlinks, devices, FIFOs, GNU long names, sparse files, base-256
 * sizes, bad checksums, trailing garbage) throws. Paths are validated by the caller with
 * assertSafeRelPath before any use. See docs/security/dependency-reviews.md.
 */

import { quoteUntrusted } from "../fs-safe/display.js";

export class ArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArchiveError";
  }
}

export interface TarEntry {
  path: string;
  bytes: Uint8Array;
}

export interface TarLimits {
  maxEntries: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

const BLOCK = 512;
const PAX_ALLOWED = new Set(["path", "mtime", "atime", "ctime", "uid", "gid", "uname", "gname", "comment"]);
const decoder = new TextDecoder("utf-8", { fatal: true });

function str(buf: Uint8Array, off: number, len: number): string {
  let end = off;
  while (end < off + len && buf[end] !== 0) end++;
  try {
    return decoder.decode(buf.subarray(off, end));
  } catch {
    throw new ArchiveError("header field is not UTF-8");
  }
}

function octal(buf: Uint8Array, off: number, len: number): number {
  if (((buf[off] ?? 0) & 0x80) !== 0) throw new ArchiveError("base-256 numbers are not supported");
  const s = str(buf, off, len).trim();
  if (s === "") return 0;
  if (!/^[0-7]{1,11}$/.test(s)) throw new ArchiveError("bad octal number in header");
  return parseInt(s, 8);
}

function checksumOk(h: Uint8Array): boolean {
  const stored = octal(h, 148, 8);
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : (h[i] ?? 0);
  return sum === stored;
}

function parsePax(data: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  let i = 0;
  while (i < data.length) {
    let sp = i;
    while (sp < data.length && data[sp] !== 0x20) sp++;
    if (sp >= data.length || sp - i > 8) throw new ArchiveError("bad pax record");
    const lenStr = str(data, i, sp - i);
    if (!/^[1-9][0-9]{0,7}$/.test(lenStr)) throw new ArchiveError("bad pax record length");
    const len = parseInt(lenStr, 10);
    if (i + len > data.length || data[i + len - 1] !== 0x0a) throw new ArchiveError("bad pax record");
    const rec = str(data, sp + 1, i + len - 1 - (sp + 1));
    const eq = rec.indexOf("=");
    if (eq <= 0) throw new ArchiveError("bad pax record");
    const key = rec.slice(0, eq);
    if (!PAX_ALLOWED.has(key)) throw new ArchiveError(`unsupported pax key ${quoteUntrusted(key, 40)}`);
    out.set(key, rec.slice(eq + 1));
    i += len;
  }
  return out;
}

export function readTar(buf: Uint8Array, limits: TarLimits): TarEntry[] {
  const entries: TarEntry[] = [];
  let off = 0;
  let total = 0;
  let count = 0;
  let paxPath: string | undefined;
  while (true) {
    if (off + BLOCK > buf.length) throw new ArchiveError("archive is truncated");
    const h = buf.subarray(off, off + BLOCK);
    if (h.every((b) => b === 0)) {
      // End of archive: everything after must be zero padding.
      for (let i = off; i < buf.length; i++) if (buf[i] !== 0) throw new ArchiveError("data after end of archive");
      break;
    }
    if (++count > limits.maxEntries) throw new ArchiveError("too many entries");
    if (!checksumOk(h)) throw new ArchiveError("header checksum mismatch");
    if (str(h, 257, 6) !== "ustar") throw new ArchiveError("not a ustar archive");
    const type = String.fromCharCode(h[156] ?? 0);
    const size = octal(h, 124, 12);
    const dataStart = off + BLOCK;
    const dataEnd = dataStart + size;
    if (dataEnd > buf.length) throw new ArchiveError("entry data is truncated");
    const name = str(h, 0, 100);
    const prefix = str(h, 345, 155);
    const headerPath = prefix ? `${prefix}/${name}` : name;
    const data = buf.subarray(dataStart, dataEnd);
    off = dataStart + Math.ceil(size / BLOCK) * BLOCK;

    switch (type) {
      case "g":
        parsePax(data); // validated, then ignored (GitHub puts the commit id here)
        break;
      case "x": {
        if (paxPath !== undefined) throw new ArchiveError("two pax headers in a row");
        const pax = parsePax(data);
        paxPath = pax.get("path") ?? "";
        break;
      }
      case "5":
        if (size !== 0) throw new ArchiveError("directory entry with data");
        paxPath = undefined;
        break;
      case "0":
      case "\0": {
        if (size > limits.maxFileBytes) throw new ArchiveError("a file in the archive is too large");
        total += size;
        if (total > limits.maxTotalBytes) throw new ArchiveError("archive content is too large");
        entries.push({ path: paxPath || headerPath, bytes: data.slice() });
        paxPath = undefined;
        break;
      }
      default:
        throw new ArchiveError(`entry type "${type === "\0" ? "NUL" : type}" is not allowed (links and special files are refused)`);
    }
  }
  if (paxPath !== undefined) throw new ArchiveError("dangling pax header");
  return entries;
}
