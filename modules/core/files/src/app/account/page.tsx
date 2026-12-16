import Link from "next/link";
import { redirect } from "next/navigation";
import AccountActions from "@/components/client/AccountActions";
import { LAYOUT } from "@/generated/layout";
import { SLOTS } from "@/generated/slots";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { slotGroup } from "@/lib/slots";

export const metadata = { title: "Your account" };

export default async function Account() {
  const { actor } = await pageContext();
  if (actor.kind !== "user") redirect("/sign-in?next=/account");
  const Nav = SLOTS["account.nav"];
  // Scoped to the signed-in user in the query itself (object-level authorization).
  const orders = await db.order.findMany({ where: { userId: actor.id }, orderBy: { createdAt: "desc" }, take: 50 });
  return (
    <div className={LAYOUT.account === "sidebar" ? "grid gap-8 md:grid-cols-[10rem_1fr]" : ""} data-layout={LAYOUT.account}>
    {LAYOUT.account === "sidebar" && <aside className="md:pt-3 [&_nav]:flex-col"><Nav /></aside>}
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between"><h1 className="font-display text-3xl">Your account</h1>{LAYOUT.account === "tabs" && <Nav />}</div>
      <section>
        <h2 className="mb-4 text-lg font-medium">Orders</h2>
        {orders.length === 0 ? <p className="text-muted">No orders yet.</p> : (
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {orders.map((o) => (
              <li key={o.id} className="flex justify-between p-4">
                <Link className="underline" href={`/account/orders/${o.id}`}>{o.number}</Link>
                <span className="text-muted">{o.status.replace("_", " ")}</span>
                <span>{formatMoney(o.totalMinor, o.currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {slotGroup("account.", ["account.nav"]).map(([key, Slot]) => <Slot key={key} userId={actor.id} />)}
      <section>
        <h2 className="mb-4 text-lg font-medium">Your data</h2>
        <AccountActions />
      </section>
    </div>
    </div>
  );
}
