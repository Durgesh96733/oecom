import type { PrismaClient } from "../../src/generated/prisma/client";

/** A sample promo code: 10% off from a modest minimum spend, unlimited uses, valid for 90 days. */
export default async function seed(db: PrismaClient): Promise<void> {
  const product = await db.product.findFirst({ where: { active: true }, select: { currency: true, priceMinor: true } });
  if (!product) return;
  await db.coupon.upsert({
    where: { code: "WELCOME10" },
    update: {},
    create: { code: "WELCOME10", type: "percent", value: 1000, minSubtotalMinor: product.priceMinor, endsAt: new Date(Date.now() + 90 * 86_400_000) },
  });
  console.log("b2c-experience: sample promo code WELCOME10 (10% off, 90 days) — delete it before launch");
}
