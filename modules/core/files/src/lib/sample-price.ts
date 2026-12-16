import { STORE_CURRENCY } from "./store";

/**
 * Sample data only (used by prisma/seeds): the sample catalogue is written with prices in US cents,
 * which look wrong in stores priced in a currency with a much smaller unit (₹22 for a smart plug).
 * Converts them to a plausible, "x99"-style price in the store's currency. Not an exchange rate.
 */
const SCALE: Record<string, number> = { INR: 80 };

export function samplePrice(usdCents: number): number {
  const scale = SCALE[STORE_CURRENCY];
  if (!scale) return usdCents;
  const minor = usdCents * scale;
  const unit = 10_000; // round to whole hundreds of the main unit, then subtract one (₹1,799)
  return Math.max(unit, Math.round(minor / unit) * unit) - 100;
}
