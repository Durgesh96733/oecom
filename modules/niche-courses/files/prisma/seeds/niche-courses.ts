import type { PrismaClient } from "../../src/generated/prisma/client";

/** Sample attribute values (from the pack's declared lists) for the products other modules seed. */
const SAMPLES: Record<string, readonly string[]> = {"level": ["Beginner", "Intermediate", "Advanced"], "duration": ["4", "12", "30"], "language": ["English", "Hindi", "Spanish"], "format": ["Video", "Text", "Live"], "certificate": ["Yes", "No", "Yes"]};

/** Pass 1: nothing to create — this pack's samples are the products core and other modules seed. */
export default async function seed(_db: PrismaClient): Promise<void> {}

/** Pass 2 (after every module's seed): tags products that have no attributes yet with sample values. */
export async function afterAll(db: PrismaClient): Promise<void> {
  const products = await db.product.findMany({ where: { active: true, attributes: { none: {} } }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true } });
  for (const [i, p] of products.entries()) {
    for (const [key, values] of Object.entries(SAMPLES)) {
      await db.productAttribute.create({ data: { productId: p.id, key, value: values[i % values.length] as string } });
    }
  }
  if (products.length) console.log(`niche-courses: tagged ${products.length} more products`);
}
