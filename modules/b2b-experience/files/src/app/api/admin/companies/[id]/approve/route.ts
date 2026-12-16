import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";

/** Store admin (role + 2FA) approves a pending company (B2BX-05). Compare-and-set, audited. */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", params: Params, body: z.object({}).strict() }, async ({ actor, params, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  if (!(await db.company.findUnique({ where: { id: params.id } }))) throw notFound();
  await db.$transaction(async (tx) => {
    const r = await tx.company.updateMany({ where: { id: params.id, status: "pending" }, data: { status: "approved" } });
    if (r.count !== 1) throw conflict("Only pending companies can be approved.", "not_pending");
    await audit({ actor, action: "module.b2b-experience.company_approved", target: `company:${params.id}`, ip }, tx);
  });
  return { approved: true };
});
