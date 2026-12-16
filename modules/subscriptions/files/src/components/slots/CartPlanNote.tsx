import { db } from "@/lib/db";
import { INTERVALS, isInterval } from "@/modules/subscriptions/plans";

/** Tells the customer, before checkout, that the cart holds a subscription and its rules. */
export default async function CartPlanNote({ cart }: { cart: { lines: { productId: string }[] } }) {
  const plans = await db.plan.findMany({ where: { productId: { in: cart.lines.map((l) => l.productId) } } });
  const plan = plans[0];
  if (!plan || !isInterval(plan.interval)) return null;
  const alone = cart.lines.length === 1;
  return (
    <aside role={alone ? undefined : "alert"} className="rounded-card border border-line p-4 text-sm">
      <p>This is a subscription billed every {INTERVALS[plan.interval].label} until you cancel.</p>
      {!alone && <p className="text-red-700">A subscription has to be checked out on its own. Please remove the other items.</p>}
    </aside>
  );
}
