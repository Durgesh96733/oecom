import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** Subscription counts and the most recent ones. Re-checks admin access itself (defence in depth). */
export default async function AdminSubscriptions() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const counts = await db.subscription.groupBy({ by: ["status"], _count: { _all: true } });
  const recent = await db.subscription.findMany({ orderBy: { createdAt: "desc" }, take: 10, include: { plan: { include: { product: { select: { name: true } } } } } });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Subscriptions</h2>
      <p className="mt-2 text-sm text-muted">{counts.map((c) => `${c.status}: ${c._count._all}`).join(" · ") || "None yet."}</p>
      {recent.length > 0 && (
        <ul className="mt-3 divide-y divide-line text-sm">
          {recent.map((s) => (
            <li key={s.id} className="py-2">
              {s.plan.product.name} — {formatMoney(s.amountMinor, s.currency)} — {s.status}{s.cancelAtPeriodEnd ? " (cancels at period end)" : ""}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
