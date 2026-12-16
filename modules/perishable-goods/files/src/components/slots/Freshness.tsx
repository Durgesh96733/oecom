import { db } from "@/lib/db";
import { STORE_LOCALE } from "@/lib/store";
import { storeTimeZone } from "@/lib/store-time";

/** Best-before date and the no-returns notice on perishable product pages. */
export default async function Freshness({ product }: { product: { id: string; kind: string } }) {
  if (product.kind !== "perishable") return null;
  const p = await db.product.findUnique({ where: { id: product.id }, select: { bestBefore: true, noReturns: true } });
  if (!p) return null;
  return (
    <div className="rounded-card border border-line bg-surface p-4 text-sm">
      {p.bestBefore && <p>Best before {new Intl.DateTimeFormat(STORE_LOCALE, { timeZone: storeTimeZone(), dateStyle: "medium" }).format(p.bestBefore)}</p>}
      {p.noReturns && <p className="mt-1 text-muted">Fresh food: this item cannot be returned once delivered.</p>}
    </div>
  );
}
