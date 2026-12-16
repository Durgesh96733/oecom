import type { PrismaClient } from "../../src/generated/prisma/client";
import { PRODUCT_TYPES, SETTINGS } from "../../src/generated/settings";
import { STORE_CURRENCY } from "../../src/lib/store";
import { samplePrice } from "../../src/lib/sample-price";

/**
 * Sample plans, one product per billing interval the owner chose. Stores that sell physical or
 * perishable goods get a "box" (shipped every period); others get a membership (no delivery).
 */
export default async function seed(db: PrismaClient): Promise<void> {
  const intervals = Array.isArray(SETTINGS["billingIntervals"]) ? (SETTINGS["billingIntervals"] as string[]) : ["monthly"];
  const types = PRODUCT_TYPES as readonly string[];
  const boxKind = types.find((t) => t === "physical" || t === "perishable");
  const base = boxKind ? { name: "Monthly Box", kind: boxKind, group: "box" } : { name: "Membership", kind: "membership", group: "membership" };
  const prices: Record<string, number> = { monthly: 1_500, quarterly: 4_200, yearly: 15_000 };
  const labels: Record<string, string> = { monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };
  for (const interval of intervals) {
    if (!(interval in prices)) continue;
    const slug = `${base.group}-${interval}`;
    const product = await db.product.upsert({
      where: { slug },
      create: { slug, kind: base.kind, name: `${base.name.replace("Monthly ", "")} — ${labels[interval]}`, description: "A sample subscription plan.", priceMinor: samplePrice(prices[interval] ?? 1_500), currency: STORE_CURRENCY, stock: null },
      update: {},
    });
    await db.plan.upsert({ where: { productId: product.id }, create: { productId: product.id, interval, group: base.group }, update: {} });
  }
  console.log(`subscriptions: seeded ${intervals.length} plan(s)`);
}
