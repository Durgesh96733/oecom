import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { conflict, forbidden, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { requireMember } from "@/modules/b2b-experience/company";

/**
 * Approve or reject a buyer's request (B2B-04): approver or admin of the SAME company (404
 * otherwise), never the requester; only pending requests (compare-and-set). Audited.
 */
const Params = z.object({ id: z.string().min(1).max(64), decision: z.enum(["approve", "reject"]) }).strict();

export const POST = withRoute({ access: "verified-customer", rateLimit: "strict", params: Params, body: z.object({}).strict() }, async ({ actor, params, ip }) => {
  const m = await requireMember(actor, { roles: ["approver", "admin"], approved: true });
  const a = await db.approval.findUnique({ where: { id: params.id } });
  if (!a || a.companyId !== m.companyId) throw notFound();
  if (a.requestedById === m.userId) throw forbidden();
  const status = params.decision === "approve" ? "approved" : "rejected";
  await db.$transaction(async (tx) => {
    const r = await tx.approval.updateMany({ where: { id: a.id, status: "pending" }, data: { status, decidedById: m.userId, decidedAt: new Date() } });
    if (r.count !== 1) throw conflict("This request was already decided.", "already_decided");
    await audit({ actor, action: `module.b2b-wholesale.approval_${status}`, target: `approval:${a.id}`, detail: { total: a.totalMinor, currency: a.currency }, ip }, tx);
  });
  return { status };
});
