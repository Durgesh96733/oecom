import "server-only";
import type { PricedCart } from "@/lib/pricing";
import { lineTotal, sum } from "@/lib/money";
import { parseLines, parseOffer } from "./snapshots";

/**
 * Rebuilds the priced order of an offered quote ONLY from stored server data (the request
 * snapshot + the admin's offer), with integer money. The stored total must match exactly.
 */
export function pricedFromOffer(q: { currency: string; linesJson: string; offerJson: string | null; shippingMinor: number | null; totalMinor: number | null }): PricedCart {
  const lines = parseLines(q.linesJson);
  const offer = parseOffer(q.offerJson);
  if (!offer || offer.length !== lines.length || q.shippingMinor === null || q.totalMinor === null) throw new Error("quote has no complete offer");
  const priced = lines.map((l, i) => {
    const unit = offer[i] as number;
    return { productId: l.productId, variantId: l.variantId, name: l.name, variantName: l.variantName, unitPriceMinor: unit, quantity: l.quantity, lineTotalMinor: lineTotal(unit, l.quantity), discountMinor: 0 };
  });
  const subtotalMinor = sum(priced.map((l) => l.lineTotalMinor));
  const totalMinor = sum([subtotalMinor, q.shippingMinor]);
  if (totalMinor !== q.totalMinor) throw new Error("quote total does not match its offer");
  // Quotes are priced by the store: no promo code applies on top.
  return { currency: q.currency, lines: priced, facts: [], subtotalMinor, discountMinor: 0, discountLabel: null, taxMinor: 0, shippingMinor: q.shippingMinor, totalMinor };
}
