/**
 * Makes an untrusted string safe to show in a terminal or log: control and format characters
 * (ANSI/OSC escapes, bidi overrides, NUL, newlines) are shown as \\uXXXX instead of being interpreted.
 * Red-team finding (Phase 1): archive entry names reached error messages raw.
 */
export function quoteUntrusted(value: string, max = 120): string {
  const clipped = value.length > max ? `${value.slice(0, max)}…` : value;
  return `"${clipped.replace(/[\p{Cc}\p{Cf}"\\]/gu, (c) => (c === '"' || c === "\\" ? `\\${c}` : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`))}"`;
}

/** Strips anything a terminal could interpret from text we print (defence in depth in the CLI). */
export function terminalSafe(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === "\n" || c === "\t" ? c : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));
}
