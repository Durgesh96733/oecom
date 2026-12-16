import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db, type Tx } from "@/lib/db";
import { forbidden, notFound, unauthorized } from "@/lib/http/errors";
import type { Actor } from "@/lib/session";

/**
 * Company tenancy (tenant-isolation-company). Membership and role are read from the database on
 * every call — never from the session — so a removed or demoted member loses access at once.
 * Every company-scoped query in this module and in b2b-wholesale starts from `membership()`.
 */
export const ROLES = ["admin", "approver", "buyer"] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (r: string): r is Role => (ROLES as readonly string[]).includes(r);

export async function membership(userId: string, client: Tx | typeof db = db) {
  return client.companyMember.findUnique({ where: { userId }, include: { company: true } });
}

/** True if this user buys for an approved company (unlocks business-only features). */
export async function isApprovedCompanyBuyer(client: Tx | typeof db, userId: string): Promise<boolean> {
  const m = await membership(userId, client);
  return m?.company.status === "approved";
}

/**
 * The caller's membership, or an error: anonymous 401, not a member 404 (nothing to see), wrong
 * role 403. `approved` additionally requires the store to have approved the company.
 */
export async function requireMember(actor: Actor, opts: { roles?: readonly Role[]; approved?: boolean } = {}, client: Tx | typeof db = db) {
  if (actor.kind !== "user") throw unauthorized();
  const m = await membership(actor.id, client);
  if (!m) throw notFound();
  if (opts.approved && m.company.status !== "approved") throw forbidden();
  if (opts.roles && !(opts.roles as readonly string[]).includes(m.role)) throw forbidden();
  return m;
}

export const INVITE_TTL_MS = 7 * 86_400_000;
export const MAX_OPEN_INVITES = 20;
export const newInviteToken = () => randomBytes(32).toString("base64url");
export const hashInviteToken = (t: string) => createHash("sha256").update(`invite:v1:${t}`).digest("hex");
