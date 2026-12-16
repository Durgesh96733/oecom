import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ENV_DECLS } from "@/generated/env-decls";
import { EnvError, isWeakSecret, parseEnv } from "@/lib/env";
import { scan } from "../../scripts/check-bundle-secrets.mjs";

const GOOD_SECRET = "fake-k7Q2xV9mR4tW8yB3nL6pZ1cF5hJ0sD2a";
// Required secrets contributed by this store's modules (e.g. DOWNLOAD_SIGNING_SECRET), each with its own value.
const MODULE_SECRETS: string[] = (ENV_DECLS as readonly { name: string; validator: string; required: boolean }[]).filter((d) => d.validator === "secret-32" && d.required && d.name !== "AUTH_SECRET").map((d) => d.name);
const moduleSecrets = Object.fromEntries(MODULE_SECRETS.map((n, i) => [n, `${GOOD_SECRET}-${n.toLowerCase()}-${i}`]));
const base = { APP_ENV: "development", APP_URL: "http://localhost:3000", DATABASE_URL: "file:./dev.db", AUTH_SECRET: GOOD_SECRET, PAYMENT_PROVIDER: "test", EMAIL_PROVIDER: "console", ...moduleSecrets };
const prod = { ...base, APP_ENV: "production", APP_URL: "https://shop.example", DATABASE_URL: "postgresql://u:p@db/shop", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_live_0123456789abcdef", STRIPE_WEBHOOK_SECRET: "whsec_0123456789abcdefABCD", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_123", EMAIL_FROM: "shop@shop.example" };

describe("CORE-11 environment validation at boot", () => {
  it("accepts a valid development and production configuration", () => {
    expect(() => parseEnv(base)).not.toThrow();
    expect(() => parseEnv(prod)).not.toThrow();
  });

  it.each([
    ["missing AUTH_SECRET", { ...base, AUTH_SECRET: "" }],
    ["short secret", { ...base, AUTH_SECRET: "tooshort" }],
    ["placeholder secret", { ...base, AUTH_SECRET: "changeme" }],
    ["low-variety secret", { ...base, AUTH_SECRET: "a".repeat(40) }],
    ["http in production", { ...prod, APP_URL: "http://shop.example" }],
    ["SQLite in production", { ...prod, DATABASE_URL: "file:./prod.db" }],
    ["test payments in production", { ...prod, PAYMENT_PROVIDER: "test" }],
    ["console e-mail in production", { ...prod, EMAIL_PROVIDER: "console" }],
    ["Stripe test key in production", { ...prod, STRIPE_SECRET_KEY: "sk_test_0123456789abcdef" }],
    ["Stripe without webhook secret", { ...base, PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_0123456789abcdef" }],
    ["breached-password check off in production", { ...prod, HIBP_CHECK: "false" }],
    ["unknown APP_ENV", { ...base, APP_ENV: "prod" }],
    ["bad database URL", { ...base, DATABASE_URL: "mysql://x" }],
  ])("refuses to start with %s", (_n, source) => {
    expect(() => parseEnv(source)).toThrow(EnvError);
  });

  it("Razorpay: only with the India region pack, all three keys set, and no test keys in production", () => {
    const hasPack = (ENV_DECLS as readonly { name: string }[]).some((d) => d.name === "RAZORPAY_KEY_ID");
    const rzp = { RAZORPAY_KEY_ID: "rzp_live_0123456789abcd", RAZORPAY_KEY_SECRET: "fakeSecret0123456789abcdef", RAZORPAY_WEBHOOK_SECRET: `${GOOD_SECRET}-rzp` };
    const prodRzp = { ...prod, PAYMENT_PROVIDER: "razorpay", ...rzp };
    if (!hasPack) {
      expect(() => parseEnv(prodRzp)).toThrow(/region-in/);
      return;
    }
    expect(() => parseEnv(prodRzp)).not.toThrow();
    expect(() => parseEnv({ ...prodRzp, RAZORPAY_KEY_ID: "rzp_test_0123456789abcd" })).toThrow(EnvError);
    for (const k of Object.keys(rzp)) expect(() => parseEnv({ ...prodRzp, [k]: "" })).toThrow(EnvError);
    expect(() => parseEnv({ ...prodRzp, RAZORPAY_WEBHOOK_SECRET: "changeme" })).toThrow(EnvError);
  });

  it.each(MODULE_SECRETS.length ? MODULE_SECRETS : ["(none in this store)"])("refuses to start with module secret %s missing or weak", (name) => {
    if (!MODULE_SECRETS.includes(name)) return;
    for (const bad of ["", "tooshort", "changeme", "a".repeat(40)]) expect(() => parseEnv({ ...base, [name]: bad })).toThrow(EnvError);
  });

  it("error messages name the variable but never echo secret values", () => {
    try {
      parseEnv({ ...base, AUTH_SECRET: "tooshort-secret-value" });
    } catch (e) {
      expect((e as Error).message).toContain("AUTH_SECRET");
      expect((e as Error).message).not.toContain("tooshort-secret-value");
    }
  });

  it("weak-secret detection", () => {
    expect(isWeakSecret(GOOD_SECRET)).toBe(false);
    expect(isWeakSecret("x".repeat(64))).toBe(true);
  });

  it("the bundle scanner finds a leaked secret value and server-only code", () => {
    const dir = mkdtempSync(join(tmpdir(), "bundle-"));
    mkdirSync(join(dir, "chunks"));
    writeFileSync(join(dir, "chunks", "a.js"), `const k="${GOOD_SECRET}";`);
    writeFileSync(join(dir, "chunks", "b.js"), "new PrismaClient()");
    writeFileSync(join(dir, "chunks", "c.js"), "console.log('fine')");
    const hits: string[] = scan(dir, [["AUTH_SECRET", GOOD_SECRET]], ["PrismaClient"]);
    expect(hits).toHaveLength(2);
  });
});
