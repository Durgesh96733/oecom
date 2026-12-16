import { DELETE as couponDelete, POST as couponPost } from "@/app/api/coupons/apply/route";
import { POST as guestPost } from "@/app/api/checkout/guest/route";
import { db } from "@/lib/db";
import { STORE_CURRENCY } from "@/lib/store";
import { addToCart, cookiesFrom, createUser, joinCookies, product, req, signIn } from "../helpers";

export async function coupon(over: Partial<{ code: string; type: string; value: number; currency: string | null; minSubtotalMinor: number; maxUses: number | null; oncePerCustomer: boolean; endsAt: Date | null; active: boolean }> = {}) {
  return db.coupon.create({
    data: { code: over.code ?? `T${crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`, type: over.type ?? "percent", value: over.value ?? 1000, currency: over.currency ?? null, minSubtotalMinor: over.minSubtotalMinor ?? 0, maxUses: over.maxUses ?? null, oncePerCustomer: over.oncePerCustomer ?? false, endsAt: over.endsAt ?? null, active: over.active ?? true },
  });
}

export const apply = (cookie: string, code: string, ip?: string) => couponPost(req("POST", "/api/coupons/apply", { body: { code }, cookie, ip }));
export const removeCode = (cookie: string) => couponDelete(req("DELETE", "/api/coupons/apply", { cookie }));

/** A verified customer with `qty` of a physical product (store currency) in the cart. */
export async function shopper(priceMinor = 10_000, qty = 1, kind = "physical") {
  const u = await createUser();
  const p = await product({ priceMinor, kind, currency: STORE_CURRENCY, stock: null });
  const cookie = await addToCart(p.id, qty, await signIn(u.email));
  return { u, p, cookie };
}

/** Starts a guest checkout for an anonymous visitor's cart; returns the combined cookie. */
export async function guest(cartCookie: string, email = "guest@example.test") {
  const res = await guestPost(req("POST", "/api/checkout/guest", { body: { email }, cookie: cartCookie }));
  return { res, cookie: res.ok ? joinCookies(cartCookie, cookiesFrom(res)) : cartCookie };
}
