/**
 * Syncs stock, cost and shipping times from the supplier feed. Schedule it every N hours (the
 * owner's answer, `supplierSyncHours`): pnpm tsx scripts/sync-supplier.ts
 */
process.env.NEXT_RUNTIME ??= "nodejs";
try { process.loadEnvFile(".env"); } catch { /* use the real environment */ }
const { runSync, supplierFetcher } = await import("../src/modules/dropshipping/sync");
const fetcher = supplierFetcher();
if (!fetcher) {
  console.log("No supplier configured (SUPPLIER_API_BASE_URL and SUPPLIER_API_KEY). Nothing to do.");
} else {
  console.log(JSON.stringify(await runSync(fetcher)));
}
const { db } = await import("../src/lib/db");
await db.$disconnect();

export {};
