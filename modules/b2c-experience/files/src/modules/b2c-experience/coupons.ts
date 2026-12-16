import "server-only";
import { randomBytes } from "node:crypto";
import type { Tx } from "@/lib/db";
import { conflict } from "@/lib/http/errors";
import { formatMoney, percentOf } from "@/lib/money";

/** Codes: letters, digits and dashes, 3–32 characters, matched case-insensitively. */
export const CODE_RE = /^[A-Z0-9][A-Z0-9-]{2,31}$/;
export function normalizeCode(raw: string): string | null {
  const c = raw.trim().toUpperCase();
  return CODE_RE.test(c) ? c : null;
}

/** 12 characters from a 32-character alphabet (no 0/O/1/I): 60 bits, for single-use codes. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generateCode(): string {
  return [...randomBytes(12)].map((b) => ALPHABET[b & 31]).join("");
}

export type Coupon = { id: string; code: string; type: string; value: number; currency: string | null; minSubtotalMinor: number; maxUses: number | null; uses: number; oncePerCustomer: boolean; startsAt: Date | null; endsAt: Date | null; active: boolean };
export type CouponResult = { ok: true; amountMinor: number; label: string } | { ok: false; reason: string };

/** The same message for unknown, inactive, expired and used-up codes (B2C-02: no existence oracle). */
export const NOT_VALID = "This code isn't valid.";

export async function evaluateCoupon(
  tx: Tx,
  coupon: Coupon | null,
  ctx: { buyerId: string | null; currency: string; subtotalMinor: number; recurring: boolean },
  now = new Date(),
): Promise<CouponResult> {
  if (!coupon || !coupon.active) return { ok: false, reason: NOT_VALID };
  if ((coupon.startsAt && coupon.startsAt > now) || (coupon.endsAt && coupon.endsAt <= now)) return { ok: false, reason: NOT_VALID };
  if (coupon.maxUses !== null && coupon.uses >= coupon.maxUses) return { ok: false, reason: NOT_VALID };
  if (ctx.recurring) return { ok: false, reason: "Promo codes can't be used with subscriptions." };
  if (coupon.type === "fixed" && coupon.currency !== ctx.currency) return { ok: false, reason: NOT_VALID };
  if (ctx.subtotalMinor < coupon.minSubtotalMinor) return { ok: false, reason: `Spend at least ${formatMoney(coupon.minSubtotalMinor, ctx.currency)} to use this code.` };
  if (coupon.oncePerCustomer && ctx.buyerId) {
    const buyer = await tx.user.findUnique({ where: { id: ctx.buyerId }, select: { isAnonymous: true } });
    if (buyer?.isAnonymous) return { ok: false, reason: "Sign in with an account to use this code." };
    if (await tx.couponRedemption.findUnique({ where: { onceKey: `${coupon.id}:${ctx.buyerId}` } })) return { ok: false, reason: "You have already used this code." };
  }
  const amountMinor = coupon.type === "percent" ? percentOf(ctx.subtotalMinor, coupon.value) : Math.min(coupon.value, ctx.subtotalMinor);
  const label = coupon.type === "percent" ? `${coupon.code} (${coupon.value / 100}% off)` : `${coupon.code} (${formatMoney(coupon.value, coupon.currency ?? ctx.currency)} off)`;
  return { ok: true, amountMinor, label };
}

export async function couponForCart(tx: Tx, cartId: string): Promise<Coupon | null> {
  const cart = await tx.cart.findUnique({ where: { id: cartId }, select: { couponCode: true } });
  return cart?.couponCode ? tx.coupon.findUnique({ where: { code: cart.couponCode } }) : null;
}

/**
 * B2C-01: uses the coupon for this order, atomically. The conditional update succeeds only while
 * uses < maxUses at the moment it runs (row lock on PostgreSQL, single writer on SQLite), so two
 * concurrent orders cannot both take the last use: the loser's whole order rolls back.
 */
export async function redeem(tx: Tx, coupon: Coupon, orderId: string, userId: string): Promise<void> {
  const r = coupon.maxUses === null
    ? await tx.coupon.updateMany({ where: { id: coupon.id, active: true }, data: { uses: { increment: 1 } } })
    : await tx.coupon.updateMany({ where: { id: coupon.id, active: true, uses: { lt: coupon.maxUses } }, data: { uses: { increment: 1 } } });
  if (r.count !== 1) throw conflict("This promo code has just been used up. Remove it to continue.", "coupon_used_up");
  const onceKey = coupon.oncePerCustomer ? `${coupon.id}:${userId}` : null;
  if (onceKey && (await tx.couponRedemption.findUnique({ where: { onceKey } }))) throw conflict("You have already used this code.", "coupon_used_up");
  await tx.couponRedemption.create({ data: { couponId: coupon.id, orderId, userId, onceKey } });
}

/** An unpaid order was released: its use of the code is given back. */
export async function unredeem(tx: Tx, orderId: string): Promise<void> {
  const r = await tx.couponRedemption.findUnique({ where: { orderId } });
  if (!r) return;
  await tx.couponRedemption.delete({ where: { id: r.id } });
  await tx.coupon.updateMany({ where: { id: r.couponId, uses: { gt: 0 } }, data: { uses: { decrement: 1 } } });
}
