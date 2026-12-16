import { FORBIDDEN_KEYS } from "./answers.js";

export class UnsafeInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeInputError";
  }
}

export interface SafeJsonLimits {
  maxBytes: number;
  maxDepth: number;
  maxNodes: number;
  maxStringLength: number;
}

export const CONFIG_LIMITS: SafeJsonLimits = { maxBytes: 64 * 1024, maxDepth: 8, maxNodes: 10_000, maxStringLength: 4_096 };

/**
 * Measures bracket nesting of raw JSON text without parsing it, so a deeply nested document
 * is rejected before JSON.parse does any work. Strings (with escapes) are skipped correctly.
 */
export function maxNestingDepth(text: string): number {
  let depth = 0;
  let max = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (inString) {
      if (ch === 0x5c /* \ */) i++;
      else if (ch === 0x22 /* " */) inString = false;
      continue;
    }
    if (ch === 0x22) inString = true;
    else if (ch === 0x7b || ch === 0x5b) {
      depth++;
      if (depth > max) max = depth;
    } else if (ch === 0x7d || ch === 0x5d) depth--;
  }
  return max;
}

/**
 * Parses untrusted JSON with hard limits:
 * - byte size, nesting depth (checked before parsing), node count, string length
 * - rejects "__proto__", "constructor", "prototype" keys anywhere (prototype pollution)
 * - rejects a leading BOM-less non-object root
 * Returns plain data only (objects, arrays, strings, finite numbers, booleans, null).
 */
export function parseUntrustedJson(input: string | Uint8Array, limits: SafeJsonLimits = CONFIG_LIMITS): unknown {
  const bytes = typeof input === "string" ? Buffer.byteLength(input, "utf8") : input.byteLength;
  if (bytes > limits.maxBytes) throw new UnsafeInputError(`file is larger than ${limits.maxBytes} bytes`);
  let text: string;
  if (typeof input === "string") text = input;
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(input);
    } catch {
      throw new UnsafeInputError("file is not valid UTF-8");
    }
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (maxNestingDepth(text) > limits.maxDepth) throw new UnsafeInputError(`JSON is nested deeper than ${limits.maxDepth} levels`);

  let nodes = 0;
  let value: unknown;
  try {
    value = JSON.parse(text, (key, v: unknown) => {
      if (FORBIDDEN_KEYS.has(key)) throw new UnsafeInputError(`forbidden key "${key}"`);
      if (++nodes > limits.maxNodes) throw new UnsafeInputError("JSON has too many values");
      if (typeof v === "string" && v.length > limits.maxStringLength) throw new UnsafeInputError("a string value is too long");
      return v;
    });
  } catch (e) {
    if (e instanceof UnsafeInputError) throw e;
    throw new UnsafeInputError("file is not valid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new UnsafeInputError("top level must be a JSON object");
  return value;
}
