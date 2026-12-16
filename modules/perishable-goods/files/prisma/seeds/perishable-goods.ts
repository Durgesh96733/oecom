import type { PrismaClient } from "../../src/generated/prisma/client";
import { samplePrice } from "../../src/lib/sample-price";
import { STORE_CURRENCY } from "../../src/lib/store";

/**
 * Runs after the catalog seeds: perishable sample products get a best-before date 10 days ahead and
 * are marked non-returnable; delivery windows (09–12 and 16–19 UTC) for the next 7 days, 10 places each.
 */
export async function afterAll(db: PrismaClient): Promise<void> {
  // Stores that also sell non-perishable goods get one perishable sample so the delivery step shows.
  if ((await db.product.count({ where: { kind: "perishable" } })) === 0) {
    await db.product.upsert({
      where: { slug: "fresh-sourdough" },
      create: { slug: "fresh-sourdough", name: "Fresh Sourdough Loaf", description: "Baked this morning; best within a few days.", kind: "perishable", priceMinor: samplePrice(800), currency: STORE_CURRENCY, stock: 30 },
      update: {},
    });
  }
  await db.product.updateMany({ where: { kind: "perishable", bestBefore: null }, data: { bestBefore: new Date(Date.now() + 10 * 86_400_000), noReturns: true } });
  if ((await db.deliverySlot.count()) > 0) return;
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const rows = [];
  for (let d = 1; d <= 7; d++) {
    for (const [from, to] of [[9, 12], [16, 19]] as const) {
      const base = day.getTime() + d * 86_400_000;
      rows.push({ startsAt: new Date(base + from * 3_600_000), endsAt: new Date(base + to * 3_600_000), capacity: 10 });
    }
  }
  await db.deliverySlot.createMany({ data: rows });
  console.log("perishable-goods: sample best-before dates and 14 delivery windows");
}

export default async function seed(): Promise<void> {}
