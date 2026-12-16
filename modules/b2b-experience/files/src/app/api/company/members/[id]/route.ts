import { z } from "zod";
import { audit } from "@/lib/audit";
import { db, type Tx } from "@/lib/db";
import { conflict, forbidden, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { requireMember } from "@/modules/b2b-experience/company";

/**
 * Member management (B2BX-02): company admins only, members of their own company only (404
 * otherwise), never their own membership, and the company always keeps at least one admin.
 */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z.object({ role: z.enum(["admin", "approver", "buyer"]) }).strict();

async function target(tx: Tx, companyId: string, memberId: string, selfId: string) {
  const t = await tx.companyMember.findUnique({ where: { id: memberId } });
  if (!t || t.companyId !== companyId) throw notFound();
  if (t.userId === selfId) throw forbidden();
  return t;
}
async function keepsAnAdmin(tx: Tx, companyId: string, losing: { role: string }) {
  if (losing.role !== "admin") return;
  if ((await tx.companyMember.count({ where: { companyId, role: "admin" } })) <= 1) throw conflict("A company needs at least one admin.", "last_admin");
}

export const PATCH = withRoute({ access: "verified-customer", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body, ip }) => {
  const me = await requireMember(actor, { roles: ["admin"] });
  await db.$transaction(async (tx) => {
    const t = await target(tx, me.companyId, params.id, me.userId);
    if (body.role !== "admin") await keepsAnAdmin(tx, me.companyId, t);
    await tx.companyMember.update({ where: { id: t.id }, data: { role: body.role } });
    await audit({ actor, action: "module.b2b-experience.role_changed", target: `company-member:${t.id}`, detail: { from: t.role, to: body.role }, ip }, tx);
  });
  return { updated: true };
});

export const DELETE = withRoute({ access: "verified-customer", rateLimit: "strict", params: Params }, async ({ actor, params, ip }) => {
  const me = await requireMember(actor, { roles: ["admin"] });
  await db.$transaction(async (tx) => {
    const t = await target(tx, me.companyId, params.id, me.userId);
    await keepsAnAdmin(tx, me.companyId, t);
    await tx.companyMember.delete({ where: { id: t.id } });
    await audit({ actor, action: "module.b2b-experience.member_removed", target: `company-member:${t.id}`, detail: { role: t.role }, ip }, tx);
  });
  return { removed: true };
});
