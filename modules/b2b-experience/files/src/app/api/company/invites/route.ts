import { z } from "zod";
import { SETTINGS } from "@/generated/settings";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { env } from "@/lib/env";
import { conflict, forbidden } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { hashInviteToken, INVITE_TTL_MS, MAX_OPEN_INVITES, newInviteToken, requireMember } from "@/modules/b2b-experience/company";

const Body = z.object({ email: z.email().max(254), role: z.enum(["admin", "approver", "buyer"]) }).strict();

/**
 * Invite a colleague (company admins of approved companies). The token is 256 random bits, stored
 * only as a hash, single use, valid 7 days, and bound to this e-mail address.
 */
export const POST = withRoute({ access: "verified-customer", rateLimit: "strict", body: Body }, async ({ actor, body, ip }) => {
  if (SETTINGS["multiUserCompanies"] === false) throw forbidden();
  const m = await requireMember(actor, { roles: ["admin"], approved: true });
  const open = await db.companyInvite.count({ where: { companyId: m.companyId, acceptedAt: null, expiresAt: { gt: new Date() } } });
  if (open >= MAX_OPEN_INVITES) throw conflict("Too many open invitations. Wait for some to be accepted or expire.", "too_many_invites");
  const email = body.email.toLowerCase();
  const token = newInviteToken();
  await db.$transaction(async (tx) => {
    await tx.companyInvite.create({ data: { companyId: m.companyId, email, role: body.role, tokenHash: hashInviteToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS), createdById: actor.kind === "user" ? actor.id : "" } });
    await audit({ actor, action: "module.b2b-experience.invite_sent", target: `company:${m.companyId}`, detail: { role: body.role }, ip }, tx);
  });
  await sendMail({
    to: email,
    subject: `You're invited to buy for ${m.company.name}`,
    text: `You have been invited to join ${m.company.name} as ${body.role}.\n\nSign in (or create an account) with this e-mail address, then open:\n${env().APP_URL}/account/join#${token}\n\nThe link works once and expires in 7 days.`,
  });
  return { invited: true };
});
