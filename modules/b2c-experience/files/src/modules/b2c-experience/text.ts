/**
 * Plain text from users (reviews). Removes control characters and Unicode bidi/format controls
 * (which can disguise text), normalises to NFC and collapses runs of blank lines. It is still
 * rendered as text by React (escaped): this is not an HTML sanitiser and nothing here is ever
 * inserted as HTML.
 */
/** Removes control characters and Unicode bidi/format controls (no regex: lint-clean, no suppression). */
const isControl = (c: number) => c <= 0x08 || (c >= 0x0b && c <= 0x1f) || (c >= 0x7f && c <= 0x9f) || c === 0x061c || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2060 && c <= 0x2069) || c === 0xfeff;
const stripControl = (s: string) => Array.from(s).filter((ch) => !isControl(ch.codePointAt(0) ?? 0)).join("");

export function cleanText(input: string, maxLength: number): string {
  return stripControl(input.normalize("NFC")).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, maxLength);
}

/** "Asha Rao" → "Asha R."; never an e-mail address. */
export function publicName(name: string): string {
  const parts = cleanText(name, 80).split(/\s+/).filter((p) => p && !p.includes("@"));
  const [firstPart] = parts;
  const lastPart = parts.at(-1);
  if (!firstPart) return "Customer";
  const first = firstPart.slice(0, 30);
  const last = parts.length > 1 && lastPart ? ` ${lastPart.charAt(0).toUpperCase()}.` : "";
  return `${first}${last}`;
}
