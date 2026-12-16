import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";

/** Review moderation: publish or hide (store admin with 2FA; audited). */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z.object({ status: z.enum(["published", "hidden"]) }).strict();

export const PATCH = withRoute({ access: "admin", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const r = await db.review.findUnique({ where: { id: params.id } });
  if (!r) throw notFound();
  await db.$transaction(async (tx) => {
    await tx.review.update({ where: { id: r.id }, data: { status: body.status } });
    await audit({ actor, action: "module.b2c-experience.review_moderated", target: `review:${r.id}`, detail: { from: r.status, to: body.status }, ip }, tx);
  });
  return { status: body.status };
});
