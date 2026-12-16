import { describe, expect, it } from "vitest";
import { POST as creditRoute } from "@/app/api/admin/companies/[id]/credit/route";
import { PATCH as updateCompany } from "@/app/api/company/route";
import { db } from "@/lib/db";
import { NET_TERMS_DAYS } from "@/modules/b2b-wholesale/tiers";
import { addToCart, createUser, params, placeOrderWith, product, req, signIn } from "../helpers";
import { company, completeCompanySteps } from "./b2b-experience-fixtures";

async function storeAdmin(mfa = true) {
  const a = await createUser({ role: "admin" });
  const cookie = await signIn(a.email);
  if (mfa) await db.user.update({ where: { id: a.id }, data: { twoFactorEnabled: true } });
  return cookie;
}
const setCredit = (cookie: string, id: string, creditLimitMinor: number) => creditRoute(req("POST", `/api/admin/companies/${id}/credit`, { body: { creditLimitMinor }, cookie }), params({ id }));

/** A company buyer at the end of checkout (approval limit high enough that approval is not in the way). */
async function buyerAtCheckout(opts: { creditMinor?: number; priceMinor?: number; status?: "pending" | "approved" } = {}) {
  const c = await company({ status: opts.status ?? "approved", limitMinor: 100_000_000 });
  if (opts.creditMinor) await db.company.update({ where: { id: c.company.id }, data: { creditLimitMinor: opts.creditMinor } });
  const cookie = await addToCart((await product({ priceMinor: opts.priceMinor ?? 5_000, stock: null })).id, 1, c.m.buyer.cookie);
  await completeCompanySteps(cookie, "PO-77");
  return { ...c, cookie };
}
const code = async (r: Response) => ({ status: r.status, code: ((await r.json()) as { code?: string }).code });

describe.skipIf(!NET_TERMS_DAYS)("B2B-05 net payment terms", () => {
  it("an approved company within its credit gets a confirmed, unpaid order with a due date", async () => {
    const c = await buyerAtCheckout({ creditMinor: 20_000 });
    const before = Date.now();
    expect((await placeOrderWith(c.cookie, "invoice")).status).toBe(200);
    const o = await db.order.findFirstOrThrow({ where: { userId: c.m.buyer.user.id } });
    expect(o).toMatchObject({ status: "confirmed_unpaid", paymentProvider: "invoice", companyId: c.company.id });
    const days = ((o.paymentDueAt?.getTime() ?? 0) - before) / 86_400_000;
    expect(days).toBeGreaterThan(NET_TERMS_DAYS! - 0.01);
    expect(days).toBeLessThan(NET_TERMS_DAYS! + 0.01);
  });

  it("no credit by default; pending companies and retail customers are refused", async () => {
    for (const c of [await buyerAtCheckout(), await buyerAtCheckout({ creditMinor: 1_000_000, status: "pending" })]) {
      expect(await code(await placeOrderWith(c.cookie, "invoice"))).toEqual({ status: 409, code: "method_unavailable" });
    }
    const u = await createUser();
    const cookie = await addToCart((await product({ stock: null })).id, 1, await signIn(u.email));
    await completeCompanySteps(cookie);
    expect(await code(await placeOrderWith(cookie, "invoice"))).toEqual({ status: 409, code: "method_unavailable" });
    expect(await db.order.count({ where: { userId: u.id } })).toBe(0);
  });

  it("outstanding unpaid invoices count against the limit", async () => {
    const c = await buyerAtCheckout({ creditMinor: 12_000, priceMinor: 5_000 });
    await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: c.m.admin.user.id, companyId: c.company.id, status: "shipped_unpaid", currency: "USD", subtotalMinor: 8_000, taxMinor: 0, shippingMinor: 0, totalMinor: 8_000, idempotencyKey: crypto.randomUUID(), paymentProvider: "invoice", expiresAt: new Date() } });
    expect(await code(await placeOrderWith(c.cookie, "invoice"))).toEqual({ status: 409, code: "method_unavailable" });
  });

  it("two buyers ordering at once cannot both use the same credit", async () => {
    const c = await company({ limitMinor: 100_000_000, roles: ["admin", "approver", "buyer"] });
    await db.company.update({ where: { id: c.company.id }, data: { creditLimitMinor: 8_000 } });
    const carts = [];
    for (const who of [c.m.buyer, c.m.approver]) {
      const cookie = await addToCart((await product({ priceMinor: 5_000, stock: null })).id, 1, who.cookie);
      await completeCompanySteps(cookie);
      carts.push(cookie);
    }
    const results = await Promise.all(carts.map((k) => placeOrderWith(k, "invoice")));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await db.order.count({ where: { companyId: c.company.id, paymentProvider: "invoice" } })).toBe(1);
  });

  it("only the store admin (with 2FA) sets the credit limit; the company cannot raise its own", async () => {
    const c = await company();
    expect((await setCredit(c.m.admin.cookie, c.company.id, 1_000_000)).status).toBe(403);
    expect((await setCredit(await storeAdmin(false), c.company.id, 1_000_000)).status).toBe(403);
    const self = await updateCompany(req("PATCH", "/api/company", { body: { creditLimitMinor: 1_000_000 }, cookie: c.m.admin.cookie }));
    expect(self.status).toBe(400);
    expect((await db.company.findUniqueOrThrow({ where: { id: c.company.id } })).creditLimitMinor).toBe(0);
    for (const bad of [-1, 1.5, Number.MAX_SAFE_INTEGER]) expect((await setCredit(await storeAdmin(), c.company.id, bad)).status).toBe(400);
    expect((await setCredit(await storeAdmin(), c.company.id, 50_000)).status).toBe(200);
    expect((await db.company.findUniqueOrThrow({ where: { id: c.company.id } })).creditLimitMinor).toBe(50_000);
    expect(await db.auditLog.count({ where: { target: `company:${c.company.id}`, action: "module.b2b-wholesale.credit_limit_set" } })).toBe(1);
  });

  it("paying by invoice does not skip order approval for buyers", async () => {
    const c = await company({ limitMinor: 1_000 });
    await db.company.update({ where: { id: c.company.id }, data: { creditLimitMinor: 1_000_000 } });
    const cookie = await addToCart((await product({ priceMinor: 5_000, stock: null })).id, 1, c.m.buyer.cookie);
    await completeCompanySteps(cookie);
    expect(await code(await placeOrderWith(cookie, "invoice"))).toEqual({ status: 409, code: "approval_required" });
  });
});
