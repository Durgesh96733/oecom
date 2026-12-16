import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { STORE_COUNTRY } from "@/lib/store";

export default async function ShippingInfo({ product }: { product: { currency: string } }) {
  const methods = await db.shippingMethod.findMany({ where: { active: true, currency: product.currency }, orderBy: { priceMinor: "asc" } });
  const domestic = methods.filter((m) => m.countries !== "*" && m.countries.split(",").includes(STORE_COUNTRY));
  const cheapest = domestic[0];
  if (!cheapest) return null;
  return (
    <aside className="rounded-card border border-line p-4 text-sm">
      <p>Ships in {cheapest.minDays}–{cheapest.maxDays} days from {formatMoney(cheapest.priceMinor, product.currency)}.</p>
      {cheapest.freeOverMinor !== null && <p className="text-muted">Free {cheapest.name.toLowerCase()} shipping over {formatMoney(cheapest.freeOverMinor, product.currency)}.</p>}
      {methods.some((m) => m.countries === "*") && <p className="text-muted">We also ship internationally.</p>}
    </aside>
  );
}
