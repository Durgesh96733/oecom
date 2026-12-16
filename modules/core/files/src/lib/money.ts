/**
 * Money as integer minor units (integer-money). No floating point anywhere in price math.
 * Every operation checks that results stay safe integers, so overflow becomes an error instead
 * of a silently wrong total.
 */
import { STORE_LOCALE } from "./store";
/** Absolute sanity bound for any line; the cart's limit is lower (99 unless a module raises it). */
export const MAX_QUANTITY = 10_000;
export const DEFAULT_LINE_QUANTITY = 99;
// The largest value a Prisma `Int` column holds on PostgreSQL (int4): every stored amount — prices, totals,
// limits — stays below it on both databases (SQLite integers are 64-bit, PostgreSQL `integer` is 32-bit).
// That is 21,474,836.47 in a two-decimal currency (₹2.1 crore, $21.4 million) per amount.
export const MAX_MINOR = 2_147_483_647;

export class MoneyError extends Error {}

export function assertMinor(n: number): number {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_MINOR) throw new MoneyError("amount out of range");
  return n;
}

export function assertQuantity(q: unknown): number {
  if (typeof q !== "number" || !Number.isInteger(q) || q < 1 || q > MAX_QUANTITY) throw new MoneyError("invalid quantity");
  return q;
}

export function lineTotal(unitMinor: number, quantity: number): number {
  return assertMinor(assertMinor(unitMinor) * assertQuantity(quantity));
}

export function sum(values: readonly number[]): number {
  return assertMinor(values.reduce((a, b) => a + assertMinor(b), 0));
}

/** Basis-point percentage (e.g. 1800 = 18%), rounded half up, integer-only. */
export function percentOf(minor: number, basisPoints: number): number {
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000) throw new MoneyError("invalid rate");
  return assertMinor(Math.floor((assertMinor(minor) * basisPoints + 5_000) / 10_000));
}

/** Formatted in the store's locale (e.g. en-IN shows ₹1,23,456.00). */
export function formatMoney(minor: number, currency: string, locale: string = STORE_LOCALE): string {
  const digits = new Intl.NumberFormat(locale, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(minor / 10 ** digits);
}

/**
 * Splits `total` across `weights` in proportion (largest remainder; ties go to the earlier item).
 * Integer-only (BigInt for the products). Each share is ≤ its weight when total ≤ sum(weights), and
 * the shares always add up to exactly `total`. Used to spread a discount across order lines (D17).
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  assertMinor(total);
  const sumW = sum(weights);
  if (weights.length === 0 || sumW === 0) {
    if (total !== 0) throw new MoneyError("nothing to allocate against");
    return weights.map(() => 0);
  }
  if (total > sumW) throw new MoneyError("allocation larger than its base");
  const T = BigInt(total);
  const S = BigInt(sumW);
  const base = weights.map((w) => (T * BigInt(w)) / S);
  const rems = weights.map((w, i) => ({ i, r: (T * BigInt(w)) % S }));
  let left = Number(T - base.reduce((a, b) => a + b, 0n));
  rems.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  const out = base.map(Number);
  for (const { i } of rems) {
    if (left === 0) break;
    out[i] = (out[i] ?? 0) + 1;
    left--;
  }
  return out;
}
