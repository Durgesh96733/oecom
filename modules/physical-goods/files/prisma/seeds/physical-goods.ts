import type { PrismaClient } from "../../src/generated/prisma/client";
import { SETTINGS } from "../../src/generated/settings";
import { STORE_COUNTRY, STORE_CURRENCY } from "../../src/lib/store";
import { samplePrice } from "../../src/lib/sample-price";

/** Sample options and shipping methods, following the owner's answers. */
export default async function seed(db: PrismaClient): Promise<void> {
  const track = SETTINGS["trackInventory"] !== false;
  const tote = await db.product.findUnique({ where: { slug: "everyday-tote" } });
  if (tote) {
    for (const v of [
      { sku: "TOTE-S-NAT", name: "Small / Natural", priceMinor: null, stock: 15 },
      { sku: "TOTE-L-NAT", name: "Large / Natural", priceMinor: samplePrice(4_000), stock: 10 },
      { sku: "TOTE-L-NAV", name: "Large / Navy", priceMinor: samplePrice(4_000), stock: 3 },
    ]) {
      await db.variant.upsert({ where: { sku: v.sku }, create: { ...v, stock: track ? v.stock : null, productId: tote.id }, update: {} });
    }
  }
  if (!track) await db.product.updateMany({ data: { stock: null } });

  const methods = [
    { name: "Standard", countries: STORE_COUNTRY, priceMinor: samplePrice(500), freeOverMinor: samplePrice(5_000), minDays: 3, maxDays: 5 },
    { name: "Express", countries: STORE_COUNTRY, priceMinor: samplePrice(1_500), freeOverMinor: null, minDays: 1, maxDays: 2 },
    ...(SETTINGS["shipsInternationally"] === true ? [{ name: "International", countries: "*", priceMinor: samplePrice(2_500), freeOverMinor: null, minDays: 7, maxDays: 14 }] : []),
  ];
  if ((await db.shippingMethod.count()) === 0) {
    for (const m of methods) await db.shippingMethod.create({ data: { ...m, currency: STORE_CURRENCY } });
  }
  console.log(`physical-goods: seeded variants and ${methods.length} shipping methods`);
}
