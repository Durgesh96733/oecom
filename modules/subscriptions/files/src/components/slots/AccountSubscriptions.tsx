import SubscriptionActions from "@/components/client/SubscriptionActions";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { isLive } from "@/modules/subscriptions/actions";
import { INTERVALS, isInterval } from "@/modules/subscriptions/plans";

const LABEL: Record<string, string> = { trialing: "Free trial", active: "Active", past_due: "Payment problem", canceled: "Ended", incomplete: "Starting" };
const date = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");

/** The viewer's subscriptions. Re-checks the viewer owns the account (defence in depth). No provider ids rendered. */
export default async function AccountSubscriptions({ userId }: { userId: string }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.id !== userId) return null;
  const subs = await db.subscription.findMany({ where: { userId: actor.id }, include: { plan: { include: { product: { select: { name: true } } } } }, orderBy: { createdAt: "desc" } });
  if (subs.length === 0) return null;
  return (
    <section>
      <h2 className="mb-4 text-lg font-medium">Subscriptions</h2>
      <ul className="divide-y divide-line rounded-card border border-line bg-surface">
        {subs.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <span>
              <span className="font-medium">{s.plan.product.name}</span>{" "}
              <span className="text-muted">
                — {formatMoney(s.amountMinor, s.currency)} every {isInterval(s.plan.interval) ? INTERVALS[s.plan.interval].label : s.plan.interval} · {LABEL[s.status] ?? s.status}
                {isLive(s.status) ? (s.cancelAtPeriodEnd ? ` · ends ${date(s.currentPeriodEnd)}` : ` · renews ${date(s.currentPeriodEnd)}`) : ""}
              </span>
            </span>
            {isLive(s.status) && <SubscriptionActions id={s.id} cancelling={s.cancelAtPeriodEnd} canUpdateCard={s.providerCustomerId !== null} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
