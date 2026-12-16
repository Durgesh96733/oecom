import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";

/**
 * Creates a fresh SQLite database for the test run. The whole tests/.tmp folder is deleted first,
 * so `db push` always starts from an empty file and no destructive reset is ever needed.
 *
 * TEST_DATABASE_URL=postgresql://… runs the same tests on PostgreSQL instead (CI does both). That
 * database must be new and empty: it is never reset here. Generate the client for it first with
 * `prisma generate --schema prisma/schema.postgres.prisma`.
 */
export default function setup() {
  rmSync("tests/.tmp", { recursive: true, force: true });
  mkdirSync("tests/.tmp", { recursive: true });
  const pg = process.env.TEST_DATABASE_URL;
  if (pg !== undefined && !pg.startsWith("postgresql://")) throw new Error("TEST_DATABASE_URL must be a postgresql:// URL");
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "db", "push", "--schema", pg ? "prisma/schema.postgres.prisma" : "prisma/schema.prisma"], {
    env: { ...process.env, DATABASE_URL: pg ?? "file:./tests/.tmp/test.db" },
    stdio: "pipe",
  });
}
