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
    "slug": "wireless-earbuds",
    "name": "Wireless Earbuds",
    "description": "Noise-cancelling, 24 h with case.",
    "priceMinor": 7900,
    "attributes": {
      "brand": "Voltra",
      "connectivity": "Bluetooth",
      "warranty": "12",
      "power": "Battery 24 h",
      "condition": "New"
    }
  },
  {
    "slug": "usb-c-hub",
    "name": "USB-C Hub 7-in-1",
    "description": "HDMI, SD and 100 W pass-through.",
    "priceMinor": 4500,
    "attributes": {
      "brand": "Kettle Labs",
      "connectivity": "USB-C",
      "warranty": "24",
      "power": "100 W pass-through",
      "condition": "New"
    }
  },
  {
    "slug": "smart-plug",
    "name": "Smart Plug",
    "description": "Schedules and energy monitoring.",
    "priceMinor": 2200,
    "attributes": {
      "brand": "Nimbus",
      "connectivity": "Wi-Fi",
      "warranty": "24",
      "power": "230 V",
      "condition": "New"
    }
  },
  {
    "slug": "refurb-speaker",
    "name": "Bookshelf Speaker (refurbished)",
    "description": "Tested and cleaned, like new.",
    "priceMinor": 9900,
    "attributes": {
      "brand": "Voltra",
      "connectivity": "Wired",
      "warranty": "12",
      "power": "40 W",
      "condition": "Refurbished"
    }
  }
] as const;

const SAMPLES: Record<string, readonly string[]> = {"brand": ["Voltra", "Kettle Labs", "Nimbus"], "connectivity": ["Bluetooth", "USB-C", "Wi-Fi", "Wired"], "warranty": ["12", "24"], "power": ["Battery 24 h", "100 W pass-through", "230 V", "40 W"], "condition": ["New", "Refurbished"]};

export default async function seed(db: PrismaClient): Promise<void> {
  const kind = (PRODUCT_TYPES as readonly string[]).find((t) => t === "physical" || t === "perishable");
  if (!kind) {
    console.log("niche-electronics: no physical sample products for this store type");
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
  console.log(`niche-electronics: seeded ${ITEMS.length} sample products`);
}

/** Pass 2 (after every module's seed): tags products that have no attributes yet with sample values. */
export async function afterAll(db: PrismaClient): Promise<void> {
  const products = await db.product.findMany({ where: { active: true, attributes: { none: {} } }, orderBy: { createdAt: "asc" }, take: 20, select: { id: true } });
  for (const [i, p] of products.entries()) {
    for (const [key, values] of Object.entries(SAMPLES)) {
      await db.productAttribute.create({ data: { productId: p.id, key, value: values[i % values.length] as string } });
    }
  }
  if (products.length) console.log(`niche-electronics: tagged ${products.length} more products`);
}
