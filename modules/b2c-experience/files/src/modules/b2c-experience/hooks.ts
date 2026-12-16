import "server-only";
import { HOOKS } from "@/generated/hooks";
import type { Tx } from "@/lib/db";
import type { StoreHooks } from "@/lib/hooks";
import { conflict } from "@/lib/http/errors";
import { couponForCart, evaluateCoupon, redeem, unredeem } from "./coupons";
import { GUEST_CHECKOUT, GUEST_KINDS } from "./settings";

/** Once an order is confirmed (paid, or accepted as pay-later), its code leaves the customer's carts. */
async function clearUsedCode(tx: Tx, orderId: string) {
  const r = await tx.couponRedemption.findUnique({ where: { orderId }, select: { userId: true, coupon: { select: { code: true } } } });
  if (r) await tx.cart.updateMany({ where: { userId: r.userId, couponCode: r.coupon.code }, data: { couponCode: null } });
}

const hooks: StoreHooks = {
  module: "b2c-experience",

  guestCheckout(kinds) {
    return GUEST_CHECKOUT && kinds.length > 0 && kinds.every((k) => GUEST_KINDS.has(k));
  },

  async discount(tx, ctx) {
    const coupon = await couponForCart(tx, ctx.cartId);
    if (!coupon) return null;
    const r = await evaluateCoupon(tx, coupon, ctx);
    return r.ok ? { amountMinor: r.amountMinor, label: r.label } : null;
  },

  // A code on the cart that no longer applies stops the order: never silently charge full price.
  async beforePlaceOrder(tx, ctx) {
    const cart = await tx.cart.findUnique({ where: { id: ctx.cartId }, select: { couponCode: true } });
    if (cart?.couponCode && ctx.priced.discountMinor === 0) throw conflict("Your promo code can no longer be used. Remove it from your cart to continue.", "coupon_invalid");
  },

  async onOrderCreated(tx, { orderId, actor, cartId }) {
    if (!cartId || actor.kind !== "user") return;
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { discountMinor: true, paymentProvider: true } });
    if (!order || order.discountMinor === 0) return;
    const coupon = await couponForCart(tx, cartId);
    if (!coupon) throw conflict("Your promo code can no longer be used. Remove it from your cart to continue.", "coupon_invalid");
    await redeem(tx, coupon, orderId, actor.id);
    // The code stays on the cart while the order is unpaid (a switch to cash on delivery re-prices the
    // same cart). Pay-later orders are confirmed right away, so the code is done now.
    if (HOOKS.some((h) => h.offlinePayment?.method === order.paymentProvider)) await clearUsedCode(tx, orderId);
  },

  async onOrderPaid(tx, { orderId }) {
    await clearUsedCode(tx, orderId);
  },

  async onOrderReleased(tx, { orderId }) {
    await unredeem(tx, orderId);
  },

  async exportData(tx, userId) {
    return {
      reviews: await tx.review.findMany({ where: { userId }, select: { productId: true, rating: true, title: true, body: true, status: true, createdAt: true } }),
      wishlist: await tx.wishlistItem.findMany({ where: { userId }, select: { productId: true, createdAt: true } }),
      couponRedemptions: await tx.couponRedemption.findMany({ where: { userId }, select: { orderId: true, createdAt: true, coupon: { select: { code: true } } } }),
    };
  },

  async onAccountDeleted(tx, userId) {
    await tx.wishlistItem.deleteMany({ where: { userId } });
    await tx.review.deleteMany({ where: { userId } });
  },

  policies: {
    "wishlist-item:delete": (a, r) => a.kind === "user" && !a.guest && r.ownerId === a.id,
  },
};

export default hooks;
