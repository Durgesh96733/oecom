/**
 * Deletes guest (checkout-only) accounts older than 7 days that never placed an order, with their
 * sessions and carts. Guest accounts WITH orders are kept: the orders belong to them.
 * Run daily from cron or your platform's scheduler: pnpm tsx scripts/purge-guests.ts
 */
process.env.NEXT_RUNTIME ??= "nodejs";
try { process.loadEnvFile(".env"); } catch { /* use the real environment */ }
const { db } = await import("../src/lib/db");
const cutoff = new Date(Date.now() - 7 * 86_400_000);
const r = await db.user.deleteMany({ where: { isAnonymous: true, createdAt: { lt: cutoff }, orders: { none: {} } } });
console.log(`Deleted ${r.count} unused guest account(s).`);
await db.$disconnect();

export {};
