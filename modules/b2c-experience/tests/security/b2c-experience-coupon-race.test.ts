import { describe, expect, it } from "vitest";
import { POST as testPay } from "@/app/api/dev/test-payment/route";
import { db } from "@/lib/db";
import { expireStaleOrders, providerLines } from "@/lib/checkout/engine";
import { allocate, sum } from "@/lib/money";
import { STORE_CURRENCY } from "@/lib/store";
import { addToCart, completeAllSteps, createUser, placeOrderWith, product, req, signIn } from "../helpers";
import { apply, coupon, removeCode, shopper } from "./b2c-experience-fixtures";

const order = (cookie: string) => placeOrderWith(cookie);
const ready = async (code: string, priceMinor = 10_000, qty = 1) => {
  const s = await shopper(priceMinor, qty);
  expect((await apply(s.cookie, code)).status).toBe(200);
  await completeAllSteps(s.cookie, { currency: STORE_CURRENCY });
  return s;
};
const pay = (cookie: string, orderId: string) => testPay(req("POST", "/api/dev/test-payment", { body: { orderId }, cookie }));

describe("B2C-01 promo codes are redeemed atomically and priced only by the server", () => {
  it("two checkouts racing for the last use: exactly one order gets it, the other is refused (no full-price fallback)", async () => {
    const c = await coupon({ maxUses: 1 });
    const [a, b] = [await ready(c.code), await ready(c.code)];
    const results = await Promise.all([order(a.cookie), order(b.cookie)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).uses).toBe(1);
    expect(await db.couponRedemption.count({ where: { couponId: c.id } })).toBe(1);
    expect(await db.order.count({ where: { userId: { in: [a.u.id, b.u.id] } } })).toBe(1);
  });

  it("redeem() itself refuses the last use when another order took it after the coupon was read", async () => {
    const { redeem } = await import("@/modules/b2c-experience/coupons");
    const c = await coupon({ maxUses: 1 });
    const stale = { ...c }; // read while uses was 0
    await db.coupon.update({ where: { id: c.id }, data: { uses: 1 } }); // someone else's order committed
    const u = await createUser();
    await expect(db.$transaction((tx) => redeem(tx, stale, "order-x", u.id))).rejects.toMatchObject({ status: 409 });
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).uses).toBe(1);
  });

  it("the discount is split across lines: shares add up, none exceeds its line, provider lines add up to the total", async () => {
    const c = await coupon({ value: 3333 }); // 33.33 %
    const u = await createUser();
    let cookie = await signIn(u.email);
    for (const price of [999, 1_001, 2_503]) cookie = await addToCart((await product({ priceMinor: price, kind: "physical", currency: STORE_CURRENCY, stock: null })).id, 3, cookie);
    expect((await apply(cookie, c.code)).status).toBe(200);
    await completeAllSteps(cookie, { currency: STORE_CURRENCY });
    expect((await order(cookie)).status).toBe(200);
    const o = await db.order.findFirstOrThrow({ where: { userId: u.id }, include: { lines: true } });
    expect(o.discountMinor).toBe(Math.floor((o.subtotalMinor * 3333 + 5_000) / 10_000));
    expect(sum(o.lines.map((l) => l.discountMinor))).toBe(o.discountMinor);
    for (const l of o.lines) {
      expect(l.discountMinor).toBeGreaterThanOrEqual(0);
      expect(l.discountMinor).toBeLessThanOrEqual(l.lineTotalMinor);
    }
    expect(o.totalMinor).toBe(o.subtotalMinor - o.discountMinor + o.shippingMinor + o.taxMinor);
    expect(sum(providerLines(o).map((l) => l.unitPriceMinor * l.quantity))).toBe(o.totalMinor);
  });

  it("allocate(): exact, proportional, never above a weight, deterministic", () => {
    expect(allocate(10, [10, 10, 10])).toEqual([4, 3, 3]);
    expect(allocate(1, [1, 2])).toEqual([0, 1]);
    expect(allocate(0, [5, 7])).toEqual([0, 0]);
    expect(allocate(12, [12, 0])).toEqual([12, 0]);
    for (let i = 0; i < 200; i++) {
      const w = Array.from({ length: 1 + (i % 7) }, (_, j) => ((i * 7919 + j * 104_729) % 100_000) + 1);
      const t = (i * 31_337) % (sum(w) + 1);
      const a = allocate(t, w);
      expect(sum(a)).toBe(t);
      a.forEach((x, j) => expect(x).toBeLessThanOrEqual(w[j]!));
    }
    expect(() => allocate(11, [5, 5])).toThrow();
  });

  it("an unpaid order that expires gives its use back; a paid order keeps it", async () => {
    const c = await coupon({ maxUses: 1 });
    const a = await ready(c.code);
    expect((await order(a.cookie)).status).toBe(200);
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).uses).toBe(1);
    await db.order.updateMany({ where: { userId: a.u.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expireStaleOrders();
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).uses).toBe(0);
    expect(await db.couponRedemption.count({ where: { couponId: c.id } })).toBe(0);

    const b = await ready(c.code);
    const placed = (await (await order(b.cookie)).json()) as { orderId: string };
    expect((await pay(b.cookie, placed.orderId)).status).toBe(200);
    await expireStaleOrders();
    expect((await db.coupon.findUniqueOrThrow({ where: { id: c.id } })).uses).toBe(1);
    // and the used code has left the buyer's cart
    expect((await db.cart.findMany({ where: { userId: b.u.id }, select: { couponCode: true } })).every((x) => x.couponCode === null)).toBe(true);
  });

  it("a code that stops applying stops the order instead of charging full price", async () => {
    const c = await coupon();
    const a = await ready(c.code);
    await db.coupon.update({ where: { id: c.id }, data: { active: false } });
    const r = await order(a.cookie);
    expect(r.status).toBe(409);
    expect(((await r.json()) as { code: string }).code).toBe("coupon_invalid");
    expect(await db.order.count({ where: { userId: a.u.id } })).toBe(0);
    expect((await removeCode(a.cookie)).status).toBe(200);
  });

  it("fixed amounts are capped at the subtotal and only in their own currency; minimum spend is enforced", async () => {
    const big = await coupon({ type: "fixed", value: 1_000_000, currency: STORE_CURRENCY });
    const a = await ready(big.code, 2_000);
    expect((await order(a.cookie)).status).toBe(200);
    const o = await db.order.findFirstOrThrow({ where: { userId: a.u.id } });
    expect(o.discountMinor).toBe(o.subtotalMinor);
    expect(o.totalMinor).toBe(o.shippingMinor + o.taxMinor);
    const other = await coupon({ type: "fixed", value: 100, currency: (STORE_CURRENCY as string) === "USD" ? "EUR" : "USD" });
    expect((await apply((await shopper()).cookie, other.code)).status).toBe(400);
    const min = await coupon({ minSubtotalMinor: 50_000 });
    const r = await apply((await shopper(10_000)).cookie, min.code);
    expect(r.status).toBe(400);
    expect(((await r.json()) as { code: string }).code).toBe("coupon_not_applicable");
  });

  it("once per customer: a second order by the same customer is refused", async () => {
    const c = await coupon({ oncePerCustomer: true });
    const a = await ready(c.code);
    expect((await order(a.cookie)).status).toBe(200);
    const again = await addToCart((await product({ priceMinor: 5_000, kind: "physical", currency: STORE_CURRENCY, stock: null })).id, 1, await signIn(a.u.email));
    const r = await apply(again, c.code);
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toMatch(/already used/);
  });

  const plans = (db as unknown as { plan?: { create(a: unknown): Promise<unknown> } }).plan;
  it.skipIf(!plans)("refused for subscription plans (renewals would silently cost more)", async () => {
    const c = await coupon();
    const s = await shopper();
    await plans!.create({ data: { productId: s.p.id, interval: "monthly" } });
    const r = await apply(s.cookie, c.code);
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: string }).error).toMatch(/subscriptions/);
  });

  it("the client cannot send a discount, price or total anywhere", async () => {
    const s = await shopper();
    const { POST } = await import("@/app/api/checkout/route");
    expect((await POST(req("POST", "/api/checkout", { body: { discountMinor: 5_000 }, cookie: s.cookie }))).status).toBe(400);
    const { POST: applyRoute } = await import("@/app/api/coupons/apply/route");
    expect((await applyRoute(req("POST", "/api/coupons/apply", { body: { code: "X", amountMinor: 1 }, cookie: s.cookie }))).status).toBe(400);
  });
});
