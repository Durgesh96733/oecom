import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { isApprovedCompanyBuyer } from "@/modules/b2b-experience/company";
import { moqOf } from "@/modules/b2b-wholesale/tiers";

/** Wholesale tiers, shown ONLY to members of approved companies (B2B-01). */
export default async function TierPricing({ product }: { product: { id: string; currency: string } }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || !(await isApprovedCompanyBuyer(db, actor.id))) return null;
  const p = await db.product.findUnique({ where: { id: product.id }, select: { wholesaleMoq: true, priceTiers: { orderBy: { minQuantity: "asc" } } } });
  if (!p || p.priceTiers.length === 0) return null;
  const moq = moqOf(p);
  return (
    <aside className="rounded-card border border-line p-4 text-sm">
      <p className="font-medium">Business prices</p>
      <ul className="mt-2">
        {p.priceTiers.map((t) => (
          <li key={t.id}>{Math.max(t.minQuantity, moq)}+ units: {formatMoney(t.unitPriceMinor, product.currency)} each</li>
        ))}
      </ul>
      {moq > 1 && <p className="mt-2 text-muted">Business prices start at {moq} units. Smaller quantities are charged the regular price.</p>}
    </aside>
  );
}
