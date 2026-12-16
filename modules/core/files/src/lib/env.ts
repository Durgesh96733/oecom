import "server-only";
import { z } from "zod";
import { ENV_DECLS } from "@/generated/env-decls";

/**
 * Environment validation (env-validation-at-boot). Called from src/instrumentation.ts when the
 * server starts: the process refuses to start on any problem. Rules come from the active
 * modules' manifests (src/generated/env-decls.ts) plus cross-field rules below.
 * Nothing here is importable from client code (server-only).
 */

const APP_ENVS = ["development", "test", "staging", "production"] as const;
type AppEnv = (typeof APP_ENVS)[number];

const PLACEHOLDER_RE = /^(change[-_ ]?me|secret|password|test|example|placeholder|xxx+|your[-_ ].*|<.*>)$/i;

/** Rejects short, placeholder and low-variety secrets. */
export function isWeakSecret(v: string): boolean {
  if (v.length < 32) return true;
  if (PLACEHOLDER_RE.test(v)) return true;
  if (new Set(v).size < 10) return true;
  return false;
}

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const VALIDATORS: Record<string, z.ZodType<unknown>> = {
  "app-env": z.enum(APP_ENVS),
  "app-url": z.url({ protocol: /^https?$/ }).refine((u) => !u.endsWith("/"), "no trailing slash"),
  "db-url": z.string().regex(/^(file:|postgres(ql)?:\/\/)/, "must start with file: or postgresql://"),
  "payment-provider": z.enum(["stripe", "razorpay", "test"]),
  "razorpay-key-id": z.string().regex(/^rzp_(test|live)_[A-Za-z0-9]{14}$/, "is not a Razorpay key id"),
  "razorpay-secret": z.string().regex(/^[A-Za-z0-9]{20,40}$/, "is not a Razorpay key secret"),
  gstin: z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "is not a GSTIN"),
  "email-provider": z.enum(["console", "resend"]),
  "secret-32": z.string().refine((v) => !isWeakSecret(v), "is too short or too predictable (need 32+ random characters)"),
  "stripe-secret-key": z.string().regex(/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/, "is not a Stripe secret key"),
  "stripe-webhook-secret": z.string().regex(/^whsec_[A-Za-z0-9+/=]{16,}$/, "is not a Stripe webhook signing secret"),
  nonempty: z.string().min(1),
  email: z.email(),
  bool,
  url: z.url(),
  "https-url": z.url({ protocol: /^https$/ }),
  int: z.coerce.number().int(),
  "time-zone": z.string().max(64).refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "is not an IANA time zone (e.g. Asia/Kolkata)"),
};

export interface Env {
  APP_ENV: AppEnv;
  APP_URL: string;
  DATABASE_URL: string;
  AUTH_SECRET: string;
  PAYMENT_PROVIDER: "stripe" | "razorpay" | "test";
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  EMAIL_PROVIDER: "console" | "resend";
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  TRUST_PROXY: boolean;
  HIBP_CHECK: boolean;
  [key: string]: unknown;
}

export class EnvError extends Error {
  constructor(public readonly problems: string[]) {
    // Names only: never echo a secret's value.
    super(`Invalid environment:\n  - ${problems.join("\n  - ")}`);
    this.name = "EnvError";
  }
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const problems: string[] = [];
  const out: Record<string, unknown> = {};
  for (const d of ENV_DECLS) {
    const raw = source[d.name];
    if (raw === undefined || raw === "") {
      if (d.required) problems.push(`${d.name} is required`);
      continue;
    }
    const validator = VALIDATORS[d.validator];
    if (!validator) {
      problems.push(`${d.name}: unknown validator ${d.validator}`);
      continue;
    }
    const r = validator.safeParse(raw);
    if (r.success) out[d.name] = r.data;
    else problems.push(`${d.name} ${r.error.issues[0]?.message ?? "is invalid"}`);
  }
  out["TRUST_PROXY"] ??= false;
  out["HIBP_CHECK"] ??= true;

  // Cross-field rules: insecure combinations cannot be configured.
  const appEnv = out["APP_ENV"] as AppEnv | undefined;
  const live = appEnv === "staging" || appEnv === "production";
  if (live) {
    if (typeof out["APP_URL"] === "string" && !out["APP_URL"].startsWith("https://")) problems.push("APP_URL must use https in staging/production");
    if (typeof out["DATABASE_URL"] === "string" && out["DATABASE_URL"].startsWith("file:")) problems.push("DATABASE_URL must be PostgreSQL in staging/production");
    if (out["PAYMENT_PROVIDER"] === "test") problems.push("PAYMENT_PROVIDER=test is only allowed in development/test");
    if (out["EMAIL_PROVIDER"] === "console") problems.push("EMAIL_PROVIDER=console is only allowed in development/test");
  }
  if (out["PAYMENT_PROVIDER"] === "stripe") {
    if (!out["STRIPE_SECRET_KEY"]) problems.push("STRIPE_SECRET_KEY is required when PAYMENT_PROVIDER=stripe");
    if (!out["STRIPE_WEBHOOK_SECRET"]) problems.push("STRIPE_WEBHOOK_SECRET is required when PAYMENT_PROVIDER=stripe");
    if (appEnv === "production" && String(out["STRIPE_SECRET_KEY"] ?? "").includes("_test_")) problems.push("Stripe test keys are not allowed in production");
  }
  if (out["PAYMENT_PROVIDER"] === "razorpay") {
    if (!(ENV_DECLS as readonly { name: string }[]).some((d) => d.name === "RAZORPAY_KEY_ID")) problems.push("PAYMENT_PROVIDER=razorpay needs the India region pack (region-in)");
    for (const k of ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]) if (!out[k]) problems.push(`${k} is required when PAYMENT_PROVIDER=razorpay`);
    if (appEnv === "production" && String(out["RAZORPAY_KEY_ID"] ?? "").startsWith("rzp_test_")) problems.push("Razorpay test keys are not allowed in production");
  }
  if (out["EMAIL_PROVIDER"] === "resend" && (!out["RESEND_API_KEY"] || !out["EMAIL_FROM"])) problems.push("RESEND_API_KEY and EMAIL_FROM are required when EMAIL_PROVIDER=resend");
  if (appEnv === "production" && out["HIBP_CHECK"] === false) problems.push("HIBP_CHECK cannot be disabled in production");

  if (problems.length) throw new EnvError(problems);
  return out as Env;
}

let cached: Env | null = null;
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** For tests only: forget the cached environment after changing process.env. */
export function resetEnvCache(): void {
  cached = null;
}
