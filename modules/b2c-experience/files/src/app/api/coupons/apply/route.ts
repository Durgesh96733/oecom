import { z } from "zod";
import { HOOKS } from "@/generated/hooks";
import { findCartFor, readCartToken } from "@/lib/cart";
import { db } from "@/lib/db";
import { AppError, notFound, tooMany } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";
import { priceCart } from "@/lib/pricing";
import { rateLimit } from "@/lib/rate-limit";
import { NOT_VALID, evaluateCoupon, normalizeCode } from "@/modules/b2c-experience/coupons";

/**
 * Apply or remove a promo code on the caller's cart. Only the code is accepted; the discount is
 * computed by the server (and again inside the order transaction). B2C-02: besides the route limit,
 * at most 5 code attempts per minute per IP and per cart, valid or not.
 */
const Body = z.object({ code: z.string().min(1).max(64) }).strict();

async function cartOf(req: Request, actor: Parameters<typeof findCartFor>[0]) {
  const cart = await findCartFor(actor, readCartToken(req.headers));
  if (!cart || cart.lines.length === 0) throw notFound();
  assertCan(actor, "cart:write", { type: "cart", ownerId: cart.userId, holdsCartToken: true });
  return cart;
}

export const POST = withRoute({ access: "public", rateLimit: "strict", body: Body }, async ({ req, actor, body, ip }) => {
  const cart = await cartOf(req, actor);
  for (const r of await Promise.all([rateLimit("auth", ["coupon-try", "ip", ip]), rateLimit("auth", ["coupon-try", "cart", cart.id])])) {
    if (!r.allowed) throw tooMany(r.retryAfterSec);
  }
  const code = normalizeCode(body.code);
  const coupon = code ? await db.coupon.findUnique({ where: { code } }) : null;
  const priced = await priceCart(cart.id);
  let recurring = false;
  for (const l of priced.lines) for (const h of HOOKS) if (!recurring && (await h.isRecurringProduct?.(db, l.productId))) recurring = true;
  const r = await evaluateCoupon(db, coupon, { buyerId: cart.userId, currency: priced.currency, subtotalMinor: priced.subtotalMinor, recurring });
  if (!r.ok) throw new AppError(400, r.reason, r.reason === NOT_VALID ? "coupon_invalid" : "coupon_not_applicable");
  // A new code changes the total: bump the version so checkout progress (and approvals) start again.
  await db.cart.update({ where: { id: cart.id }, data: { couponCode: code, version: { increment: 1 } } });
  return { applied: true, label: r.label, discountMinor: r.amountMinor };
});

export const DELETE = withRoute({ access: "public", rateLimit: "strict" }, async ({ req, actor }) => {
  const cart = await cartOf(req, actor);
  if (cart.couponCode) await db.cart.update({ where: { id: cart.id }, data: { couponCode: null, version: { increment: 1 } } });
  return { applied: false };
});
