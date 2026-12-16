import { z } from "zod";
import { MAX_MINOR } from "@/lib/money";

/**
 * One item of the supplier feed (DRP-02/03): untrusted data, validated item by item. Text is made
 * plain (tags and control characters removed) and capped; it is also rendered escaped by React.
 */
/** Removes control characters and Unicode bidi/format controls (no regex: lint-clean, no suppression). */
const isControl = (c: number) => c <= 0x08 || (c >= 0x0b && c <= 0x1f) || (c >= 0x7f && c <= 0x9f) || c === 0x061c || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2060 && c <= 0x2069) || c === 0xfeff;
const stripControl = (s: string) => Array.from(s).filter((ch) => !isControl(ch.codePointAt(0) ?? 0)).join("");
export function plainText(s: string, max: number): string {
  return stripControl(s.normalize("NFC"))
    .replace(/<[^>]*>?/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export const FeedItem = z.object({
  sku: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
  title: z.string().min(1).max(1_000).transform((t) => plainText(t, 200)).pipe(z.string().min(1)),
  description: z.string().max(20_000).optional().transform((t) => plainText(t ?? "", 5_000)),
  costMinor: z.number().int().min(1).max(MAX_MINOR),
  currency: z.string().regex(/^[A-Z]{3}$/),
  stock: z.number().int().min(0).max(1_000_000),
  shipMinDays: z.number().int().min(0).max(90),
  shipMaxDays: z.number().int().min(0).max(120),
}).refine((i) => i.shipMaxDays >= i.shipMinDays, "shipping range");
export type FeedItem = z.infer<typeof FeedItem>;

export const MAX_FEED_ITEMS = 5_000;

/** Draft retail price for a new SKU: cost + 50 %, rounded up to a whole unit. The owner sets the real price. */
export function suggestedPrice(costMinor: number): number {
  return Math.min(MAX_MINOR, Math.ceil((costMinor * 3) / 2 / 100) * 100);
}
