import { describe, expect, it } from "vitest";
import { POST as ship } from "@/app/api/admin/orders/[id]/ship/route";
import { db } from "@/lib/db";
import { createUser, params, req, signIn } from "../helpers";

async function order(status: string) {
  const u = await createUser();
  return db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status, currency: "USD", subtotalMinor: 100, taxMinor: 0, shippingMinor: 0, totalMinor: 100, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date(), shippingAddress: "{}" } });
}
async function adminCookie(mfa: boolean) {
  const a = await createUser({ role: "admin" });
  const cookie = await signIn(a.email);
  if (mfa) await db.user.update({ where: { id: a.id }, data: { twoFactorEnabled: true } });
  return cookie;
}
const body = { carrier: "DHL", trackingNumber: "JD0123456789" };
const call = (id: string, cookie?: string, b: unknown = body) => ship(req("POST", `/api/admin/orders/${id}/ship`, { body: b, ...(cookie ? { cookie } : {}) }), params({ id }));

describe("PHY-06 fulfilment is admin-only and follows the state machine", () => {
  it("anonymous 401, customer 403, admin without 2FA 403", async () => {
    const o = await order("paid");
    expect((await call(o.id)).status).toBe(401);
    expect((await call(o.id, await signIn((await createUser()).email))).status).toBe(403);
    expect((await call(o.id, await adminCookie(false))).status).toBe(403);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("paid");
  });

  it("admin with 2FA ships a paid order: shipment, state change and audit in one go", async () => {
    const o = await order("paid");
    expect((await call(o.id, await adminCookie(true))).status).toBe(200);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("fulfilled");
    expect(await db.shipment.count({ where: { orderId: o.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { target: `order:${o.id}`, action: "order.status_changed" } })).toBe(1);
  });

  it("an unpaid order cannot be shipped, and nothing is recorded", async () => {
    const o = await order("pending_payment");
    expect((await call(o.id, await adminCookie(true))).status).toBe(409);
    expect(await db.shipment.count({ where: { orderId: o.id } })).toBe(0);
  });

  it("tracking input is validated strictly", async () => {
    const o = await order("paid");
    const cookie = await adminCookie(true);
    expect((await call(o.id, cookie, { carrier: "<script>", trackingNumber: "1" })).status).toBe(400);
    expect((await call(o.id, cookie, { ...body, extra: true })).status).toBe(400);
  });
});
