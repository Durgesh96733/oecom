import { describe, expect, it } from "vitest";
import { DELETE as remove } from "@/app/api/company/members/[id]/route";
import { PATCH as updateCompany } from "@/app/api/company/route";
import { db } from "@/lib/db";
import { factsForCart } from "@/lib/checkout/engine";
import { companyOrder } from "@/modules/b2b-experience/invoice";
import { getActor } from "@/lib/session";
import { addToCart, params, product, req } from "../helpers";
import { company } from "./b2b-experience-fixtures";

describe("B2BX-03 removal and demotion take effect on the very next request", () => {
  it("a removed member's existing session no longer reaches company data or business facts", async () => {
    const { company: c, m } = await company();
    const order = await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: m.admin.user.id, companyId: c.id, status: "paid", currency: "USD", subtotalMinor: 100, taxMinor: 0, shippingMinor: 0, totalMinor: 100, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date() } });
    const actor = await getActor(new Headers({ cookie: m.buyer.cookie }));
    expect(await companyOrder(actor, order.id)).not.toBeNull();
    await addToCart((await product()).id, 1, m.buyer.cookie);
    expect((await remove(req("DELETE", `/api/company/members/${m.buyer.member.id}`, { cookie: m.admin.cookie }), params({ id: m.buyer.member.id }))).status).toBe(200);
    const sameSession = await getActor(new Headers({ cookie: m.buyer.cookie }));
    expect(sameSession.kind).toBe("user");
    expect(await companyOrder(sameSession, order.id)).toBeNull();
    const cart = await db.cart.findFirst({ where: { userId: m.buyer.user.id }, include: { lines: { include: { product: true } } } });
    if (cart) expect([...(await factsForCart(cart))]).not.toContain("buyer-is-company");
  });

  it("a demoted admin loses admin actions immediately", async () => {
    const { m } = await company({ roles: ["admin", "approver"] });
    await db.companyMember.update({ where: { id: m.approver.member.id }, data: { role: "admin" } });
    await db.companyMember.update({ where: { id: m.admin.member.id }, data: { role: "buyer" } });
    expect((await updateCompany(req("PATCH", "/api/company", { body: { approvalLimitMinor: 1 }, cookie: m.admin.cookie }))).status).toBe(403);
  });
});
