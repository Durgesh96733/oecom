import Link from "next/link";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { INTERVALS, isInterval, TRIAL_DAYS } from "@/modules/subscriptions/plans";

/** Billing terms of a plan product, and the other intervals of the same plan group. */
export default async function PlanInfo({ product }: { product: { id: string } }) {
  const plan = await db.plan.findUnique({ where: { productId: product.id } });
  if (!plan || !plan.active || !isInterval(plan.interval)) return null;
  const siblings = plan.group
    ? await db.plan.findMany({ where: { group: plan.group, active: true, productId: { not: product.id }, product: { active: true } }, include: { product: { select: { slug: true, priceMinor: true, currency: true } } } })
    : [];
  return (
    <aside className="rounded-card border border-line p-4 text-sm">
      <p>Subscription, billed every {INTERVALS[plan.interval].label}. Cancel any time; you keep access until the end of the paid period.</p>
      {TRIAL_DAYS > 0 && <p className="text-muted">Starts with a {TRIAL_DAYS}-day free trial.</p>}
      {siblings.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-3">
          {siblings.map((s) =>
            isInterval(s.interval) ? (
              <li key={s.id}>
                <Link className="underline" href={`/products/${encodeURIComponent(s.product.slug)}`}>
                  {formatMoney(s.product.priceMinor, s.product.currency)} every {INTERVALS[s.interval].label}
                </Link>
              </li>
            ) : null,
          )}
        </ul>
      )}
    </aside>
  );
}
