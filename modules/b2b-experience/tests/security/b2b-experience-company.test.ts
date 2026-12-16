import { describe, expect, it } from "vitest";
import { POST as approveCompany } from "@/app/api/admin/companies/[id]/approve/route";
import { PATCH as updateCompany, POST as createCompany } from "@/app/api/company/route";
import { db } from "@/lib/db";
import { factsForCart } from "@/lib/checkout/engine";
import { addToCart, createUser, params, product, req, signIn, step } from "../helpers";
import { company } from "./b2b-experience-fixtures";

const create = (cookie: string, body: unknown) => createCompany(req("POST", "/api/company", { body, cookie }));
async function adminCookie(mfa = true) {
  const a = await createUser({ role: "admin" });
  const cookie = await signIn(a.email);
  if (mfa) await db.user.update({ where: { id: a.id }, data: { twoFactorEnabled: true } });
  return cookie;
}

describe("B2BX-05 companies start pending; only the store admin approves them", () => {
  it("a verified customer creates a pending company and becomes its admin; status/role cannot be sent", async () => {
    const u = await createUser();
    const cookie = await signIn(u.email);
    expect((await create(cookie, { name: "Acme", status: "approved" })).status).toBe(400);
    expect((await create(cookie, { name: "Acme", role: "admin", companyId: "x" })).status).toBe(400);
    const res = await create(cookie, { name: "Acme Ltd", taxId: "DE 123456789" });
    expect(res.status).toBe(200);
    const m = await db.companyMember.findUniqueOrThrow({ where: { userId: u.id }, include: { company: true } });
    expect(m).toMatchObject({ role: "admin", company: { status: "pending", name: "Acme Ltd" } });
    expect((await create(cookie, { name: "Second" })).status).toBe(409);
  });

  it("an unverified customer cannot create a company", async () => {
    const u = await createUser({ verified: false });
    expect((await create(await signIn(u.email).catch(() => ""), { name: "Acme" })).status).toBeGreaterThanOrEqual(401);
  });

  it("a pending company gets no business treatment: no company facts, no PO step", async () => {
    const { m } = await company({ status: "pending", roles: ["buyer"] });
    const p = await product();
    const cookie = await addToCart(p.id, 1, m.buyer.cookie);
    await step("cart-review", {}, cookie);
    await step("account", {}, cookie);
    const cart = await db.cart.findFirstOrThrow({ where: { userId: m.buyer.user.id }, include: { lines: { include: { product: true } } } });
    expect([...(await factsForCart(cart))]).not.toContain("buyer-is-company");
    expect((await step("company-po", { poNumber: "PO-1" }, cookie)).status).toBe(404);
  });

  it("customer 403, admin without 2FA 403, admin with 2FA approves once (audited)", async () => {
    const { company: c } = await company({ status: "pending", roles: ["admin"] });
    const call = (cookie: string) => approveCompany(req("POST", `/api/admin/companies/${c.id}/approve`, { body: {}, cookie }), params({ id: c.id }));
    expect((await call(await signIn((await createUser()).email))).status).toBe(403);
    expect((await call(await adminCookie(false))).status).toBe(403);
    const admin = await adminCookie();
    expect((await call(admin)).status).toBe(200);
    expect((await call(admin)).status).toBe(409);
    expect((await db.company.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("approved");
    expect(await db.auditLog.count({ where: { target: `company:${c.id}`, action: "module.b2b-experience.company_approved" } })).toBe(1);
  });

  it("only company admins change settings; approved-company buyers get the PO step with a strict PO format", async () => {
    const { company: c, m } = await company();
    const patch = (cookie: string, body: unknown) => updateCompany(req("PATCH", "/api/company", { body, cookie }));
    expect((await patch(m.buyer.cookie, { approvalLimitMinor: 999_999 })).status).toBe(403);
    expect((await patch(m.admin.cookie, { status: "approved" })).status).toBe(400);
    expect((await patch(m.admin.cookie, { approvalLimitMinor: 50_000 })).status).toBe(200);
    expect((await db.company.findUniqueOrThrow({ where: { id: c.id } })).approvalLimitMinor).toBe(50_000);
    const cookie = await addToCart((await product()).id, 1, m.buyer.cookie);
    await step("cart-review", {}, cookie);
    await step("account", {}, cookie);
    for (const bad of ["<script>", "=cmd|' /C calc'!A0", "x".repeat(41)]) expect((await step("company-po", { poNumber: bad }, cookie)).status).toBe(400);
    expect((await step("company-po", { poNumber: "PO-2026/0042" }, cookie)).status).toBe(200);
  });
});
