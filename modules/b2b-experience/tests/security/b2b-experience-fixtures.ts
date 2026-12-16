import { db } from "@/lib/db";
import { completeAllSteps, createUser, signIn } from "../helpers";

export type Role = "admin" | "approver" | "buyer";

/** A company with one member per requested role, each signed in. Created directly (creation itself is tested separately). */
export async function company(opts: { status?: "pending" | "approved"; roles?: Role[]; limitMinor?: number } = {}) {
  const c = await db.company.create({ data: { name: `Acme ${crypto.randomUUID().slice(0, 6)}`, status: opts.status ?? "approved", approvalLimitMinor: opts.limitMinor ?? 0 } });
  const members: Record<string, { user: { id: string; email: string }; member: { id: string }; cookie: string }> = {};
  for (const role of opts.roles ?? ["admin", "approver", "buyer"]) {
    const user = await createUser();
    const member = await db.companyMember.create({ data: { companyId: c.id, userId: user.id, role } });
    members[role] = { user, member, cookie: await signIn(user.email) };
  }
  return { company: c, m: members as Record<Role, { user: { id: string; email: string }; member: { id: string }; cookie: string }> };
}

/** Every checkout step that applies to a company buyer's cart (company PO, plus shipping/GST steps when those modules are in the store). */
export async function completeCompanySteps(cookie: string, po?: string) {
  await completeAllSteps(cookie, { po });
}
