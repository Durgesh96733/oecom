import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { COD_MAX_MINOR, COD_MAX_OPEN } from "@/modules/region-in/hooks";
import { addToCart, completeAllSteps, createUser, placeOrderWith, product, signIn } from "../helpers";

/** A verified customer at the end of checkout with `qty` of a product (physical, INR by default). */
async function atCheckout(over: Partial<{ kind: string; currency: string; priceMinor: number; stock: number | null }> = {}, qty = 1) {
  const u = await createUser();
  const p = await product({ kind: over.kind ?? "physical", currency: over.currency ?? "INR", priceMinor: over.priceMinor ?? 99_900, stock: over.stock === undefined ? 10 : over.stock });
  const cookie = await addToCart(p.id, qty, await signIn(u.email));
  await completeAllSteps(cookie, { currency: over.currency ?? "INR" });
  return { u, p, cookie };
}
const reason = async (r: Response) => ({ status: r.status, code: ((await r.json()) as { code?: string }).code });

describe("IN-02 cash on delivery eligibility", () => {
  it("a physical INR order is confirmed without payment: stock reserved, cart emptied, nothing 'paid'", async () => {
    const { u, p, cookie } = await atCheckout({}, 2);
    const res = await placeOrderWith(cookie, "cod");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { redirectUrl: string }).redirectUrl).toContain("/checkout/success?order=");
    const o = await db.order.findFirstOrThrow({ where: { userId: u.id } });
    expect(o).toMatchObject({ status: "confirmed_unpaid", paymentProvider: "cod" });
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(8);
    expect(await db.cartLine.count({ where: { cart: { userId: u.id } } })).toBe(0);
    expect(await db.paymentEvent.count({ where: { orderId: o.id } })).toBe(0);
  });

  it.each([
    ["a non-physical item", { kind: "core-test" }],
    ["a non-INR price", { currency: "USD" }],
    ["more than the value cap", { priceMinor: COD_MAX_MINOR + 1 }],
  ])("refuses %s (and creates no order)", async (_n, over) => {
    const { u, cookie } = await atCheckout(over);
    expect(await reason(await placeOrderWith(cookie, "cod"))).toEqual({ status: 409, code: "method_unavailable" });
    expect(await db.order.count({ where: { userId: u.id } })).toBe(0);
  });

  it(`at most ${COD_MAX_OPEN} unpaid COD orders per customer`, async () => {
    const { u, cookie } = await atCheckout();
    for (let i = 0; i < COD_MAX_OPEN; i++) {
      await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status: "confirmed_unpaid", currency: "INR", subtotalMinor: 1, taxMinor: 0, shippingMinor: 0, totalMinor: 1, idempotencyKey: crypto.randomUUID(), paymentProvider: "cod", expiresAt: new Date() } });
    }
    expect(await reason(await placeOrderWith(cookie, "cod"))).toEqual({ status: 409, code: "method_unavailable" });
  });

  it("switching from an unpaid online attempt to COD gives the first reservation back", async () => {
    const { u, p, cookie } = await atCheckout({}, 3);
    expect((await placeOrderWith(cookie)).status).toBe(200);
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(7);
    expect((await placeOrderWith(cookie, "cod")).status).toBe(200);
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(7);
    const statuses = (await db.order.findMany({ where: { userId: u.id }, orderBy: { createdAt: "asc" } })).map((o) => o.status);
    expect(statuses).toEqual(["cancelled", "confirmed_unpaid"]);
  });

  it("if the online checkout cannot be closed at the provider, the switch is refused and nothing changes (RT-29)", async () => {
    const { u, p, cookie } = await atCheckout({}, 2);
    expect((await placeOrderWith(cookie)).status).toBe(200);
    // Started with a provider this store no longer uses: its checkout cannot be confirmed closed.
    await db.order.updateMany({ where: { userId: u.id }, data: { paymentProvider: "stripe" } });
    expect(await reason(await placeOrderWith(cookie, "cod"))).toEqual({ status: 409, code: "payment_in_progress" });
    expect((await db.order.findMany({ where: { userId: u.id } })).map((o) => o.status)).toEqual(["pending_payment"]);
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(8);
  });

  it("a repeated COD attempt after the order emptied the cart creates nothing new", async () => {
    const { u, cookie } = await atCheckout();
    const a = (await (await placeOrderWith(cookie, "cod")).json()) as { orderId: string };
    const b = await placeOrderWith(cookie, "cod");
    // The cart is empty after the first order, so the second attempt cannot create anything new.
    expect(b.status).toBeGreaterThanOrEqual(400);
    expect(await db.order.count({ where: { userId: u.id } })).toBe(1);
    expect(a.orderId).toBeTruthy();
  });
});
