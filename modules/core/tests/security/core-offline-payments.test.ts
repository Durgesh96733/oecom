import { describe, expect, it } from "vitest";
import { POST as cancelRoute } from "@/app/api/admin/orders/[id]/cancel/route";
import { POST as paymentRoute } from "@/app/api/admin/orders/[id]/payment/route";
import { expireStaleOrders } from "@/lib/checkout/engine";
import { db } from "@/lib/db";
import { addToCart, completeSteps, createUser, params, placeOrderWith, product, req, signIn } from "../helpers";

async function adminCookie(mfa = true) {
  const a = await createUser({ role: "admin" });
  const cookie = await signIn(a.email);
  if (mfa) await db.user.update({ where: { id: a.id }, data: { twoFactorEnabled: true } });
  return cookie;
}
async function unpaidOrder(status = "confirmed_unpaid", provider = "cod") {
  const u = await createUser();
  const p = await product({ stock: 5 });
  await db.product.update({ where: { id: p.id }, data: { stock: 4 } }); // one unit reserved by this order
  const o = await db.order.create({
    data: {
      number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status, currency: "USD", subtotalMinor: 2500, taxMinor: 0, shippingMinor: 0, totalMinor: 2500,
      idempotencyKey: crypto.randomUUID(), paymentProvider: provider, expiresAt: new Date(Date.now() - 3_600_000),
      lines: { create: [{ productId: p.id, nameSnapshot: p.name, unitPriceMinor: 2500, quantity: 1, lineTotalMinor: 2500 }] },
    },
  });
  return { u, p, o };
}
const pay = (cookie: string, id: string, body: unknown) => paymentRoute(req("POST", `/api/admin/orders/${id}/payment`, { body, cookie }), params({ id }));
const cancel = (cookie: string, id: string) => cancelRoute(req("POST", `/api/admin/orders/${id}/cancel`, { body: { reason: "Customer refused delivery" }, cookie }), params({ id }));
const statusOf = async (id: string) => (await db.order.findUniqueOrThrow({ where: { id } })).status;

describe("CORE-21 pay-later orders (D16)", () => {
  it("an unknown or malformed payment method is refused before anything is created", async () => {
    const u = await createUser();
    const cookie = await addToCart((await product()).id, 1, await signIn(u.email));
    await completeSteps(cookie);
    for (const method of ["nope", "<script>", "COD", "a".repeat(30)]) expect((await placeOrderWith(cookie, method)).status).toBe(400);
    expect(await db.order.count({ where: { userId: u.id } })).toBe(0);
  });

  it("only admins with 2FA record payments; the amount must equal the order total; once only", async () => {
    const { o } = await unpaidOrder();
    expect((await pay(await signIn((await createUser()).email), o.id, { amountMinor: 2500, reference: "R1" })).status).toBe(403);
    expect((await pay(await adminCookie(false), o.id, { amountMinor: 2500, reference: "R1" })).status).toBe(403);
    const admin = await adminCookie();
    expect((await pay(admin, o.id, { amountMinor: 2499, reference: "R1" })).status).toBe(400);
    expect((await pay(admin, o.id, { amountMinor: 2500, reference: "<script>" })).status).toBe(400);
    expect((await pay(admin, o.id, { amountMinor: 2500, reference: "UTR 1234" })).status).toBe(200);
    expect(await statusOf(o.id)).toBe("paid");
    expect((await pay(admin, o.id, { amountMinor: 2500, reference: "UTR 1234" })).status).toBe(409);
    expect(await db.paymentEvent.count({ where: { orderId: o.id } })).toBe(1);
  });

  it("a shipped, unpaid order becomes fulfilled when its payment is recorded", async () => {
    const { o } = await unpaidOrder("shipped_unpaid");
    expect((await pay(await adminCookie(), o.id, { amountMinor: 2500, reference: "cash" })).status).toBe(200);
    expect(await statusOf(o.id)).toBe("fulfilled");
  });

  it("online orders cannot be 'paid' by hand, and pay-later orders never expire", async () => {
    const { o: online } = await unpaidOrder("pending_payment", "stripe");
    expect((await pay(await adminCookie(), online.id, { amountMinor: 2500, reference: "x" })).status).toBe(409);
    const { o } = await unpaidOrder();
    await expireStaleOrders(new Date(Date.now() + 86_400_000));
    expect(await statusOf(o.id)).toBe("confirmed_unpaid");
  });

  it("cancelling an unpaid order releases its stock; paid orders cannot be cancelled here", async () => {
    const { p, o } = await unpaidOrder();
    const admin = await adminCookie();
    expect((await cancel(await signIn((await createUser()).email), o.id)).status).toBe(403);
    expect((await cancel(admin, o.id)).status).toBe(200);
    expect(await statusOf(o.id)).toBe("cancelled");
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(5);
    const { o: paid } = await unpaidOrder("paid");
    expect((await cancel(admin, paid.id)).status).toBe(409);
  });
});
