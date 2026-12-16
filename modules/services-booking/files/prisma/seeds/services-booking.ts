import type { PrismaClient } from "../../src/generated/prisma/client";
import { SETTINGS } from "../../src/generated/settings";
import { samplePrice } from "../../src/lib/sample-price";
import { STORE_CURRENCY } from "../../src/lib/store";

/** Two sample services, and slots for the next 7 days (09:00–17:00 UTC) with the owner's length and buffer. */
export default async function seed(db: PrismaClient): Promise<void> {
  const samples = [
    { slug: "consultation", name: "One-to-one Consultation", description: "A focused session to work through your question.", priceMinor: samplePrice(6_000) },
    { slug: "workshop", name: "Small-group Workshop", description: "Hands-on session for up to six people.", priceMinor: samplePrice(3_500) },
  ];
  for (const s of samples) await db.product.upsert({ where: { slug: s.slug }, create: { ...s, kind: "service", currency: STORE_CURRENCY, stock: null }, update: {} });
  if ((await db.bookingSlot.count()) > 0) return;
  const minutes = Number(SETTINGS["slotMinutes"] ?? 30) || 30;
  const buffer = Number(SETTINGS["bufferMinutes"] ?? 0) || 0;
  const services = await db.product.findMany({ where: { slug: { in: samples.map((s) => s.slug) } } });
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const rows = [];
  for (const svc of services) {
    for (let d = 1; d <= 7; d++) {
      for (let t = 9 * 60; t + minutes <= 17 * 60; t += minutes + buffer) {
        const start = day.getTime() + d * 86_400_000 + t * 60_000;
        rows.push({ productId: svc.id, startsAt: new Date(start), endsAt: new Date(start + minutes * 60_000), capacity: svc.slug === "workshop" ? 6 : 1 });
      }
    }
  }
  await db.bookingSlot.createMany({ data: rows });
  console.log(`services-booking: 2 sample services, ${rows.length} slots`);
}
