import { defineConfig } from "prisma/config";

try {
  process.loadEnvFile(".env");
} catch {
  /* no .env file: use the real environment */
}

const url = process.env.DATABASE_URL ?? "file:./dev.db";
const postgres = /^postgres(ql)?:\/\//.test(url);

export default defineConfig({
  // One schema per provider; both are generated from the same module fragments.
  schema: postgres ? "prisma/schema.postgres.prisma" : "prisma/schema.prisma",
  datasource: { url },
});
