import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { conflict } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { MAX_MINOR } from "@/lib/money";
import { requireMember } from "@/modules/b2b-experience/company";

const Create = z.object({ name: z.string().trim().min(2).max(100), taxId: z.string().trim().regex(/^[A-Za-z0-9 -]{3,30}$/).optional() }).strict();
const Update = z.object({ name: z.string().trim().min(2).max(100).optional(), approvalLimitMinor: z.number().int().min(0).max(MAX_MINOR).optional() }).strict();

/**
 * Create a company (B2BX-05): the caller becomes its admin; the company starts as "pending" and
 * gets no business-only features until the store admin approves it. No status/role in the body.
 */
export const POST = withRoute({ access: "verified-customer", rateLimit: "strict", body: Create }, async ({ actor, body, ip }) => {
  if (actor.kind !== "user") throw new Error("unreachable");
  if (await db.companyMember.findUnique({ where: { userId: actor.id } })) throw conflict("You already belong to a company.", "already_member");
  const company = await db.$transaction(async (tx) => {
    const c = await tx.company.create({ data: { name: body.name, taxId: body.taxId ?? null } });
    await tx.companyMember.create({ data: { companyId: c.id, userId: actor.id, role: "admin" } });
    await audit({ actor, action: "module.b2b-experience.company_created", target: `company:${c.id}`, ip }, tx);
    return c;
  });
  return { company: { id: company.id, name: company.name, status: company.status } };
});

/** Company settings: company admins only. */
export const PATCH = withRoute({ access: "verified-customer", rateLimit: "strict", body: Update }, async ({ actor, body, ip }) => {
  const m = await requireMember(actor, { roles: ["admin"] });
  const c = await db.$transaction(async (tx) => {
    const updated = await tx.company.update({ where: { id: m.companyId }, data: body });
    await audit({ actor, action: "module.b2b-experience.company_updated", target: `company:${m.companyId}`, detail: body, ip }, tx);
    return updated;
  });
  return { company: { id: c.id, name: c.name, status: c.status, approvalLimitMinor: c.approvalLimitMinor } };
});
