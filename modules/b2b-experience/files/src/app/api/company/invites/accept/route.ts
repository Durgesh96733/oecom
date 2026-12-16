import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { hashInviteToken } from "@/modules/b2b-experience/company";

const Body = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();

/**
 * Accept an invitation (B2BX-04). The signed-in, verified account's e-mail must equal the invited
 * address; the token is consumed with a compare-and-set, so it works exactly once. Every failure
 * looks the same (404).
 */
export const POST = withRoute({ access: "verified-customer", rateLimit: "strict", body: Body }, async ({ actor, body, ip }) => {
  if (actor.kind !== "user") throw new Error("unreachable");
  const invite = await db.companyInvite.findUnique({ where: { tokenHash: hashInviteToken(body.token) } });
  const user = await db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { email: true } });
  if (!invite || invite.acceptedAt || invite.expiresAt < new Date() || invite.email !== user.email.toLowerCase()) throw notFound();
  if (await db.companyMember.findUnique({ where: { userId: actor.id } })) throw conflict("You already belong to a company.", "already_member");
  await db.$transaction(async (tx) => {
    const used = await tx.companyInvite.updateMany({ where: { id: invite.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
    if (used.count !== 1) throw notFound();
    await tx.companyMember.create({ data: { companyId: invite.companyId, userId: actor.id, role: invite.role } });
    await audit({ actor, action: "module.b2b-experience.invite_accepted", target: `company:${invite.companyId}`, detail: { role: invite.role }, ip }, tx);
  });
  return { joined: true };
});
