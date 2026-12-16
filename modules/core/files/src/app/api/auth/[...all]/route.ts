import { toNextJsHandler } from "better-auth/next-js";
import { auth, dummyPasswordWork } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { sendMail } from "@/lib/email";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp, isSameOriginRequest } from "@/lib/http/security";

/**
 * Better Auth endpoints, wrapped with:
 * - our CSRF origin check (in addition to Better Auth's trusted-origin check)
 * - database rate limits per IP and per e-mail on credential endpoints (rate-limit-auth)
 * - a sign-up response that is identical whether or not the address is already registered,
 *   with equalised timing (no-account-enumeration)
 */
const handlers = toNextJsHandler(auth);
// Guest accounts are created only by the guest-checkout route (D17), never directly.
const BLOCKED_PATHS = new Set(["/sign-in/anonymous", "/delete-anonymous-user"]);
const CREDENTIAL_PATHS = new Set(["/sign-in/email", "/sign-up/email", "/request-password-reset", "/reset-password", "/two-factor/verify-totp", "/two-factor/verify-backup-code", "/send-verification-email"]);
const json = (status: number, body: unknown, extra?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

export async function GET(req: Request) {
  const ip = clientIp(req, env().TRUST_PROXY);
  const rl = await rateLimit("standard", ["auth-get", ip]);
  if (!rl.allowed) return json(429, { error: "Too many requests." }, { "retry-after": String(rl.retryAfterSec) });
  return handlers.GET(req);
}

export async function POST(req: Request) {
  const e = env();
  if (!isSameOriginRequest(req, e.APP_URL)) return json(403, { error: "You are not allowed to do that." });
  const path = new URL(req.url).pathname.replace(/^\/api\/auth/, "");
  if (BLOCKED_PATHS.has(path.replace(/\/+$/, ""))) return json(404, { error: "Not found." });
  const ip = clientIp(req, e.TRUST_PROXY);

  let email = "";
  if (CREDENTIAL_PATHS.has(path)) {
    const body: unknown = await req.clone().json().catch(() => null);
    if (body && typeof body === "object" && "email" in body && typeof (body as { email: unknown }).email === "string") {
      email = (body as { email: string }).email.trim().toLowerCase().slice(0, 254);
    }
    const checks = [rateLimit("auth", [path, "ip", ip]), ...(email ? [rateLimit("auth", [path, "email", email])] : [])];
    for (const r of await Promise.all(checks)) {
      if (!r.allowed) return json(429, { error: "Too many attempts. Please wait a minute and try again." }, { "retry-after": String(r.retryAfterSec) });
    }
  }

  if (path !== "/sign-up/email") {
    const res = await handlers.POST(req);
    if (path === "/sign-in/email" && res.ok) await audit({ actor: null, action: "auth.sign_in", target: "user", ip });
    return res;
  }

  // Sign-up: same answer for new and existing addresses.
  const res = await handlers.POST(req);
  const data: unknown = await res.clone().json().catch(() => null);
  const code = data && typeof data === "object" && "code" in data ? String((data as { code: unknown }).code) : "";
  if (res.ok) {
    await audit({ actor: null, action: "auth.sign_up", target: "user", ip });
  } else if (code.startsWith("USER_ALREADY_EXISTS")) {
    await dummyPasswordWork();
    if (email) await sendMail({ to: email, subject: "Sign-up attempt", text: "Someone tried to create an account with this e-mail address. If it was you, sign in or reset your password instead." }).catch(() => undefined);
  } else {
    // Real validation problems (weak or breached password, bad input) are shown as-is.
    return res;
  }
  return json(200, { status: "verification_sent", message: "Check your e-mail to confirm your address." });
}
