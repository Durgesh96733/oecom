import { randomBytes } from "node:crypto";
import { ENV_DECLS } from "../src/generated/env-decls";

// Test environment. Runs before every test file, before any app module is imported.
process.env.APP_ENV = "test";
process.env.APP_URL = "http://localhost:3000";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "file:./tests/.tmp/test.db";
process.env.AUTH_SECRET = "tests-only-Xq8vR2mN5pL7wK3jH9fD4sA6gZ1cB0yT";
process.env.PAYMENT_PROVIDER = "test";
process.env.EMAIL_PROVIDER = "console";
process.env.HIBP_CHECK = "false";
process.env.TRUST_PROXY = "true";

// Every secret a module declares gets a fresh random test value.
for (const d of ENV_DECLS) {
  if (d.validator === "secret-32" && !process.env[d.name]) process.env[d.name] = randomBytes(32).toString("base64url");
}
process.env.STORAGE_DIR ??= "./tests/.tmp/storage";
