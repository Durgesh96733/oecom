import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import hooks from "@/modules/b2b-experience/hooks";
import { companyOrder } from "@/modules/b2b-experience/invoice";
import { getActor } from "@/lib/session";
import { createUser, signIn } from "../helpers";
import { company } from "./b2b-experience-fixtures";

const actorOf = (cookie: string) => getActor(new Headers({ cookie }));
async function companyOrderFor(companyId: string, userId: string, status = "paid") {
  return db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId, companyId, poNumber: "PO-7", status, currency: "USD", subtotalMinor: 100, taxMinor: 0, shippingMinor: 0, totalMinor: 100, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date() } });
}

describe("B2BX-01 invoices and company orders are tenant-isolated", () => {
  it("any member of the company sees the company's order; members of other companies and outsiders do not", async () => {
    const a = await company();
    const b = await company();
    const order = await companyOrderFor(a.company.id, a.m.admin.user.id);
    expect((await companyOrder(await actorOf(a.m.buyer.cookie), order.id))?.order.id).toBe(order.id);
    expect(await companyOrder(await actorOf(b.m.admin.cookie), order.id)).toBeNull();
    expect(await companyOrder(await actorOf(await signIn((await createUser()).email)), order.id)).toBeNull();
    expect(await companyOrder({ kind: "anonymous" }, order.id)).toBeNull();
  });

  it("a personal order of a member is not a company order", async () => {
    const a = await company();
    const personal = await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: a.m.buyer.user.id, status: "paid", currency: "USD", subtotalMinor: 1, taxMinor: 0, shippingMinor: 0, totalMinor: 1, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date() } });
    expect(await companyOrder(await actorOf(a.m.admin.cookie), personal.id)).toBeNull();
  });

  it("company and PO are set on orders only for members of approved companies", async () => {
    const a = await company({ roles: ["buyer"] });
    const p = await company({ status: "pending", roles: ["buyer"] });
    for (const [c, expected] of [[a, a.company.id], [p, null]] as const) {
      const o = await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: c.m.buyer.user.id, status: "pending_payment", currency: "USD", subtotalMinor: 1, taxMinor: 0, shippingMinor: 0, totalMinor: 1, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date() } });
      await db.$transaction((tx) => hooks.onOrderCreated!(tx, { orderId: o.id, stepData: { "company-po": { poNumber: "PO-<b>" } }, actor: { kind: "user", id: c.m.buyer.user.id, role: "customer", emailVerified: true, mfa: false, guest: false } }));
      const after = await db.order.findUniqueOrThrow({ where: { id: o.id } });
      expect(after.companyId).toBe(expected);
      expect(after.poNumber).toBeNull(); // the stored PO failed the strict pattern, so it is dropped
    }
  });

  it("the only admin of a company with other members cannot delete their account", async () => {
    const a = await company({ roles: ["admin", "buyer"] });
    await expect(db.$transaction((tx) => hooks.onAccountDeleted!(tx, a.m.admin.user.id))).rejects.toThrow(/only admin/);
    await db.$transaction((tx) => hooks.onAccountDeleted!(tx, a.m.buyer.user.id));
    expect(await db.companyMember.count({ where: { userId: a.m.buyer.user.id } })).toBe(0);
  });
});
