import { describe, expect, it } from "vitest";
import { DELETE as remove, PATCH as setRole } from "@/app/api/company/members/[id]/route";
import { db } from "@/lib/db";
import { params, req } from "../helpers";
import { company } from "./b2b-experience-fixtures";

const patch = (cookie: string, id: string, role: string) => setRole(req("PATCH", `/api/company/members/${id}`, { body: { role }, cookie }), params({ id }));
const del = (cookie: string, id: string) => remove(req("DELETE", `/api/company/members/${id}`, { cookie }), params({ id }));

describe("B2BX-02 role changes", () => {
  it("buyers and approvers cannot change any role, including their own", async () => {
    const { m } = await company();
    expect((await patch(m.buyer.cookie, m.buyer.member.id, "admin")).status).toBe(403);
    expect((await patch(m.approver.cookie, m.buyer.member.id, "approver")).status).toBe(403);
    expect((await del(m.buyer.cookie, m.admin.member.id)).status).toBe(403);
    expect((await db.companyMember.findUniqueOrThrow({ where: { id: m.buyer.member.id } })).role).toBe("buyer");
  });

  it("an admin cannot change or remove their own membership (no accidental lock-out)", async () => {
    const { m } = await company();
    expect((await patch(m.admin.cookie, m.admin.member.id, "buyer")).status).toBe(403);
    expect((await del(m.admin.cookie, m.admin.member.id)).status).toBe(403);
  });

  it("members of another company are invisible (404)", async () => {
    const a = await company();
    const b = await company();
    expect((await patch(a.m.admin.cookie, b.m.buyer.member.id, "admin")).status).toBe(404);
    expect((await del(a.m.admin.cookie, b.m.buyer.member.id)).status).toBe(404);
  });

  it("the company always keeps an admin; changes are audited", async () => {
    const { m } = await company({ roles: ["admin", "buyer"] });
    expect((await patch(m.admin.cookie, m.buyer.member.id, "admin")).status).toBe(200);
    expect((await patch(m.buyer.cookie, m.admin.member.id, "buyer")).status).toBe(200);
    // Now the original admin is a buyer and the promoted member is the only admin.
    expect((await patch(m.admin.cookie, m.buyer.member.id, "buyer")).status).toBe(403);
    expect(await db.auditLog.count({ where: { action: "module.b2b-experience.role_changed", target: { in: [`company-member:${m.admin.member.id}`, `company-member:${m.buyer.member.id}`] } } })).toBe(2);
  });

  it("strict input: unknown roles and extra fields are refused", async () => {
    const { m } = await company();
    expect((await patch(m.admin.cookie, m.buyer.member.id, "owner")).status).toBe(400);
    const res = await setRole(req("PATCH", `/api/company/members/${m.buyer.member.id}`, { body: { role: "buyer", companyId: "x" }, cookie: m.admin.cookie }), params({ id: m.buyer.member.id }));
    expect(res.status).toBe(400);
  });
});
