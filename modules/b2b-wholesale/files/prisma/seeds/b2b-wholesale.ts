import type { PrismaClient } from "../../src/generated/prisma/client";

/** Sample wholesale tiers on the sample products: 10% off from 10 units, 20% off from 50. */
export default async function seed(db: PrismaClient): Promise<void> {
  const products = await db.product.findMany({ where: { active: true }, take: 5, orderBy: { createdAt: "asc" } });
  let n = 0;
  for (const p of products) {
    for (const [minQuantity, pct] of [[10, 90], [50, 80]] as const) {
      await db.priceTier.upsert({ where: { productId_minQuantity: { productId: p.id, minQuantity } }, create: { productId: p.id, minQuantity, unitPriceMinor: Math.floor((p.priceMinor * pct) / 100) }, update: {} });
      n++;
    }
  }
  console.log(`b2b-wholesale: seeded ${n} price tiers`);
}
