import "server-only";
import { hash, verify } from "@node-rs/argon2";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { anonymous, haveIBeenPwned, twoFactor } from "better-auth/plugins";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { sendMail } from "./email";
import { env } from "./env";

/**
 * Authentication (Better Auth — decision D2). Choices that matter for security:
 * - Argon2id with OWASP parameters (argon2id-passwords), 12–128 character passwords
 * - breached-password check via k-anonymity (breached-password-check)
 * - e-mail verification required and no auto sign-in: sign-up never reveals whether an address
 *   is registered (no-account-enumeration; see the sign-up wrapper in app/api/auth)
 * - database sessions: 8 h lifetime, refreshed hourly, new token on every sign-in (session-rotation),
 *   all sessions revoked on password reset
 * - HttpOnly, SameSite=Lax cookies, Secure whenever APP_URL is https (session-cookie-hardening)
 * - `role` cannot be set by any user input (input: false) — only by an admin action
 * - two-factor (TOTP) available to everyone, required for admin access (admin-mfa-required)
 * - Better Auth telemetry disabled
 * - guests (D17) are anonymous users created ONLY by a module route (the plugin's own endpoints are
 *   blocked in app/api/auth); their placeholder e-mail is on the reserved .invalid domain; they are
 *   never linked into another account, and cannot delete themselves through the plugin
 */
export const GUEST_EMAIL_DOMAIN = "guest.invalid";
const e = env();
const secure = e.APP_URL.startsWith("https://");

// OWASP Argon2id recommendation: m=19 MiB, t=2, p=1.
export const ARGON2_OPTIONS = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const auth = betterAuth({
  appName: "store",
  secret: e.AUTH_SECRET,
  baseURL: e.APP_URL,
  trustedOrigins: [e.APP_URL],
  database: prismaAdapter(db, { provider: e.DATABASE_URL.startsWith("file:") ? "sqlite" : "postgresql" }),
  telemetry: { enabled: false },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    requireEmailVerification: true,
    autoSignIn: false,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 30 * 60,
    password: {
      hash: (password) => hash(password, ARGON2_OPTIONS),
      verify: ({ hash: stored, password }) => verify(stored, password),
    },
    sendResetPassword: async ({ user, url }) => {
      await sendMail({ to: user.email, subject: "Reset your password", text: `Reset your password (valid for 30 minutes):\n${url}\n\nIf you did not ask for this, ignore this e-mail.` });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: false,
    // single-use-hashed-tokens: ≤ 30 minutes, like password reset (was 60 minutes until Phase 5)
    expiresIn: 30 * 60,
    sendVerificationEmail: async ({ user, url }) => {
      await sendMail({ to: user.email, subject: "Confirm your e-mail", text: `Confirm your e-mail address (valid for 30 minutes):\n${url}` });
    },
  },
  session: { expiresIn: 60 * 60 * 8, updateAge: 60 * 60, freshAge: 60 * 10 },
  user: { additionalFields: { role: { type: "string", input: false, required: false, defaultValue: "customer" } } },
  // Better Auth's own limiter (in memory) plus our database limiter in the route wrapper.
  rateLimit: { enabled: e.APP_ENV !== "test", window: 60, max: 30 },
  advanced: {
    useSecureCookies: secure,
    cookiePrefix: "store",
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure },
  },
  plugins: [
    anonymous({ disableDeleteAnonymousUser: true, generateName: () => "Guest", generateRandomEmail: () => `guest-${randomUUID()}@${GUEST_EMAIL_DOMAIN}` }),
    twoFactor({ issuer: "store" }), ...(e.HIBP_CHECK ? [haveIBeenPwned()] : []), nextCookies()],
});

/** Burns the same CPU as a real password hash: used to equalise timing on paths that skip hashing. */
export async function dummyPasswordWork(): Promise<void> {
  await hash("timing-equaliser-not-a-password", ARGON2_OPTIONS);
}
