import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { MAX_MINOR } from "@/lib/money";
import { assertCan } from "@/lib/policy";

/** Credit limit for net terms (B2B-05): set ONLY by the store admin (role + 2FA), never by the company. Audited. */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z.object({ creditLimitMinor: z.number().int().min(0).max(MAX_MINOR) }).strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const c = await db.company.findUnique({ where: { id: params.id } });
  if (!c) throw notFound();
  await db.$transaction(async (tx) => {
    await tx.company.update({ where: { id: c.id }, data: { creditLimitMinor: body.creditLimitMinor } });
    await audit({ actor, action: "module.b2b-wholesale.credit_limit_set", target: `company:${c.id}`, detail: { from: c.creditLimitMinor, to: body.creditLimitMinor }, ip }, tx);
  });
  return { creditLimitMinor: body.creditLimitMinor };
});
