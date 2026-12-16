import type { PrismaClient } from "../../src/generated/prisma/client";
import { PRODUCT_TYPES } from "../../src/generated/settings";
import { STORE_CURRENCY } from "../../src/lib/store";
import { samplePrice } from "../../src/lib/sample-price";

/**
 * Sample products for this niche (only when the store sells physical or perishable goods), with
 * attribute values from the pack's declared lists. Other stores keep their own samples.
 */
const ITEMS = [
  {
    "slug": "linen-overshirt",
    "name": "Linen Overshirt",
    "description": "Breathable linen, relaxed cut.",
    "priceMinor": 6900,
    "attributes": {
      "size": "M",
      "color": "Beige",
      "fit": "Relaxed",
      "gender": "Unisex",
      "material": "Linen"
    }
  },
  {
    "slug": "merino-crew",
    "name": "Merino Crew Sweater",
    "description": "Fine merino wool, slim fit.",
    "priceMinor": 8900,
    "attributes": {
      "size": "L",
      "color": "Navy",
      "fit": "Slim",
      "gender": "Men",
      "material": "Merino wool"
    }
  },
  {
    "slug": "wrap-dress",
    "name": "Cotton Wrap Dress",
    "description": "Organic cotton, midi length.",
    "priceMinor": 7900,
    "attributes": {
      "size": "S",
      "color": "Green",
      "fit": "Regular",
      "gender": "Women",
      "material": "Organic cotton"
    }
  },
  {
    "slug": "everyday-tee",
    "name": "Everyday Tee",
    "description": "Heavyweight cotton tee.",
    "priceMinor": 2500,
    "attributes": {
      "size": "M",
      "color": "White",
      "fit": "Regular",
      "gender": "Unisex",
      "material": "Cotton"
    }
  }
] as const;

const SAMPLES: Record<string, readonly string[]> = {"size": ["M", "L", "S"], "color": ["Beige", "Navy", "Green", "White"], "fit": ["Relaxed", "Slim", "Regular"], "gender": ["Unisex", "Men", "Women"], "material": ["Linen", "Merino wool", "Organic cotton", "Cotton"]};

export default async function seed(db: PrismaClient): Promise<void> {
  const kind = (PRODUCT_TYPES as readonly string[]).find((t) => t === "physical" || t === "perishable");
  if (!kind) {
    console.log("niche-fashion: no physical sample products for this store type");
    return;
  }
  for (const item of ITEMS) {
    const product = await db.product.upsert({
      where: { slug: item.slug },
      create: { slug: item.slug, kind, name: item.name, description: item.description, priceMinor: samplePrice(item.priceMinor), currency: STORE_CURRENCY, stock: 25 },
      update: {},
    });
    for (const [key, value] of Object.entries(item.attributes)) {
      await db.productAttribute.upsert({ where: { productId_key: { productId: product.id, key } }, create: { productId: product.id, key, value }, update: {} });
    }
  }
  console.log(`niche-fashion: seeded ${ITEMS.length} sample products`);
}

/** Pass 2 (after every module's seed): tags products that have no attributes yet with sample values. */
export async function afterAll(db: PrismaClient): Promise<void> {
  const products = await db.product.findMany({ where: { active: true, attributes: { none: {} } }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true } });
  for (const [i, p] of products.entries()) {
    for (const [key, values] of Object.entries(SAMPLES)) {
      await db.productAttribute.create({ data: { productId: p.id, key, value: values[i % values.length] as string } });
    }
  }
  if (products.length) console.log(`niche-fashion: tagged ${products.length} more products`);
}
