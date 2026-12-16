import type { PrismaClient } from "../../src/generated/prisma/client";
import { samplePrice } from "../../src/lib/sample-price";
import { STORE_CURRENCY } from "../../src/lib/store";

/**
 * Sample supplier SKUs, mapped to two of the sample products (after the catalog seeds), so the
 * product page shows shipping times and the admin shows orders to place. Not a real supplier.
 */
export async function afterAll(db: PrismaClient): Promise<void> {
  if ((await db.supplierProduct.count()) > 0) return;
  const products = await db.product.findMany({ where: { active: true, kind: "physical", currency: STORE_CURRENCY }, orderBy: { createdAt: "asc" }, take: 2 });
  for (const [i, p] of products.entries()) {
    await db.supplierProduct.create({ data: { sku: `DEMO-${i + 1}`, productId: p.id, costMinor: Math.min(samplePrice(500), Math.floor(p.priceMinor / 2)), stock: 50, shipMinDays: 7, shipMaxDays: 14 } });
  }
  console.log(`dropshipping: ${products.length} sample products mapped to demo supplier SKUs`);
}

export default async function seed(): Promise<void> {}
