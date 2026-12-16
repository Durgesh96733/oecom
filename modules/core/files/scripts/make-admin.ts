/**
 * Promotes an existing, e-mail-verified account to admin. Run on the server only:
 *   pnpm tsx scripts/make-admin.ts someone@example.com
 * The account must then enable two-factor authentication before /admin opens (admin-mfa-required).
 * All of the account's sessions are revoked so the new privilege takes effect on a fresh session.
 */
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

try { process.loadEnvFile(".env"); } catch { /* use the real environment */ }
const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!/^[^\s@]{1,64}@[^\s@]{1,255}$/.test(email)) {
  console.error("usage: pnpm tsx scripts/make-admin.ts <email>");
  process.exit(2);
}
const url = process.env.DATABASE_URL ?? "file:./dev.db";
const db = new PrismaClient({ adapter: url.startsWith("file:") ? new PrismaLibSql({ url }) : new PrismaPg({ connectionString: url }) });
const user = await db.user.findUnique({ where: { email } });
if (!user || !user.emailVerified) {
  console.error("No verified account with that e-mail.");
  process.exit(1);
}
await db.$transaction([
  db.user.update({ where: { id: user.id }, data: { role: "admin" } }),
  db.session.deleteMany({ where: { userId: user.id } }),
  db.auditLog.create({ data: { actorId: null, actorRole: "cli", action: "role.changed", target: `user:${user.id}`, detail: JSON.stringify({ to: "admin" }) } }),
]);
console.log("Done. The account must enable two-factor authentication before it can open /admin.");
await db.$disconnect();
