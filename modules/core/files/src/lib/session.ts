import "server-only";
import { auth } from "./auth";

/**
 * The actor making a request. Every authorization decision takes an Actor; nothing reads
 * the session directly. `mfa` is true only when the user has two-factor authentication enabled:
 * Better Auth does not create a session for such users until the second factor is verified.
 * `guest` (D17): a temporary checkout-only account; core refuses guests on non-public routes.
 */
export type Actor =
  | { kind: "anonymous" }
  | { kind: "user"; id: string; role: "customer" | "admin"; emailVerified: boolean; mfa: boolean; guest: boolean };

export const ANONYMOUS: Actor = { kind: "anonymous" };

export async function getActor(headers: Headers): Promise<Actor> {
  const s = await auth.api.getSession({ headers }).catch(() => null);
  if (!s?.user) return ANONYMOUS;
  const u = s.user as typeof s.user & { role?: string; twoFactorEnabled?: boolean | null; isAnonymous?: boolean | null };
  const guest = u.isAnonymous === true;
  return {
    kind: "user",
    id: u.id,
    // A guest is never an admin and never "verified", whatever the row says.
    role: u.role === "admin" && !guest ? "admin" : "customer",
    emailVerified: u.emailVerified === true && !guest,
    mfa: u.twoFactorEnabled === true,
    guest,
  };
}
