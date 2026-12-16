/**
 * Expires unpaid orders past their payment window and releases reserved stock.
 * Run every few minutes from cron or your platform's scheduler: pnpm tsx scripts/expire-orders.ts
 * (Checkout also runs it opportunistically.)
 */
process.env.NEXT_RUNTIME ??= "nodejs";
try { process.loadEnvFile(".env"); } catch { /* use the real environment */ }
const { expireStaleOrders } = await import("../src/lib/checkout/engine");
console.log(`Expired ${await expireStaleOrders()} order(s).`);

export {};
