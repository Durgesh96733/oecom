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
    "slug": "adult-dog-food",
    "name": "Adult Dog Food 10 kg",
    "description": "Grain-free, salmon and rice.",
    "priceMinor": 5400,
    "attributes": {
      "species": "Dog",
      "lifeStage": "Adult",
      "petSize": "Large",
      "weight": "10"
    }
  },
  {
    "slug": "kitten-food",
    "name": "Kitten Food 1.5 kg",
    "description": "Small kibble for growing cats.",
    "priceMinor": 1900,
    "attributes": {
      "species": "Cat",
      "lifeStage": "Young",
      "petSize": "All",
      "weight": "1.5"
    }
  },
  {
    "slug": "senior-dog-chews",
    "name": "Senior Dog Dental Chews",
    "description": "Gentle chews for older dogs.",
    "priceMinor": 1200,
    "attributes": {
      "species": "Dog",
      "lifeStage": "Senior",
      "petSize": "Medium",
      "weight": "0.5"
    }
  },
  {
    "slug": "bird-seed-mix",
    "name": "Wild Bird Seed Mix 2 kg",
    "description": "Sunflower, millet and oats.",
    "priceMinor": 900,
    "attributes": {
      "species": "Bird",
      "lifeStage": "All",
      "petSize": "Small",
      "weight": "2"
    }
  }
] as const;

const SAMPLES: Record<string, readonly string[]> = {"species": ["Dog", "Cat", "Bird"], "lifeStage": ["Adult", "Young", "Senior", "All"], "petSize": ["Large", "All", "Medium", "Small"], "weight": ["10", "1.5", "0.5", "2"]};

export default async function seed(db: PrismaClient): Promise<void> {
  const kind = (PRODUCT_TYPES as readonly string[]).find((t) => t === "physical" || t === "perishable");
  if (!kind) {
    console.log("niche-pet-care: no physical sample products for this store type");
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
  console.log(`niche-pet-care: seeded ${ITEMS.length} sample products`);
}

/** Pass 2 (after every module's seed): tags products that have no attributes yet with sample values. */
export async function afterAll(db: PrismaClient): Promise<void> {
  const products = await db.product.findMany({ where: { active: true, attributes: { none: {} } }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true } });
  for (const [i, p] of products.entries()) {
    for (const [key, values] of Object.entries(SAMPLES)) {
      await db.productAttribute.create({ data: { productId: p.id, key, value: values[i % values.length] as string } });
    }
  }
  if (products.length) console.log(`niche-pet-care: tagged ${products.length} more products`);
}
