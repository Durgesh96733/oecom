/**
 * Sample catalog for development. Contains no users: there is no default admin account or
 * password. Promote a real, verified account with `pnpm tsx scripts/make-admin.ts <email>`.
 */
import type { PrismaClient } from "../../src/generated/prisma/client";
import { NICHE, PRODUCT_TYPES } from "../../src/generated/settings";
import { STORE_CURRENCY } from "../../src/lib/store";
import { samplePrice } from "../../src/lib/sample-price";

export default async function seed(db: PrismaClient): Promise<void> {
  // These samples are physical goods; other product types seed their own samples in their modules.
  const kind = (PRODUCT_TYPES as readonly string[]).find((t) => t === "physical" || t === "perishable");
  if (!kind) {
    console.log("core: no physical sample products for this store type");
    return;
  }
  // These niches seed their own, fitting sample products (see the niche pack).
  if ((["fashion", "electronics", "pet-care"] as readonly string[]).includes(NICHE)) {
    console.log(`core: sample products come from the ${NICHE} niche pack`);
    return;
  }
  const products = [
    { slug: "everyday-tote", name: "Everyday Tote", description: "A sturdy canvas tote for daily errands.", priceMinor: samplePrice(3_500), stock: 40 },
    { slug: "ceramic-mug", name: "Ceramic Mug", description: "Hand-glazed stoneware, 350 ml.", priceMinor: samplePrice(1_800), stock: 25 },
    { slug: "linen-notebook", name: "Linen Notebook", description: "A5, 160 pages of dotted paper.", priceMinor: samplePrice(2_200), stock: 60 },
    { slug: "desk-lamp", name: "Brass Desk Lamp", description: "Warm light with a weighted base.", priceMinor: samplePrice(8_900), stock: 8 },
    { slug: "gift-card-note", name: "Thank-you Card Set", description: "Six letterpress cards with envelopes.", priceMinor: samplePrice(1_200), stock: null },
  ];
  for (const p of products) {
    await db.product.upsert({ where: { slug: p.slug }, create: { ...p, kind, currency: STORE_CURRENCY }, update: {} });
  }
  console.log(`core: seeded ${products.length} products`);
}
