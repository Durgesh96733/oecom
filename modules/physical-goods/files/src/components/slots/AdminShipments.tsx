import ShipForm from "@/components/client/ShipForm";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** Paid orders waiting to ship. Re-checks admin access itself (defence in depth). */
export default async function AdminShipments() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const orders = await db.order.findMany({ where: { status: { in: ["paid", "confirmed_unpaid"] }, shippingAddress: { not: null } }, orderBy: { createdAt: "asc" }, take: 25 });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">To ship</h2>
      {orders.length === 0 ? <p className="mt-3 text-sm text-muted">Nothing to ship.</p> : (
        <ul className="mt-3 divide-y divide-line">
          {orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span>{o.number} — {formatMoney(o.totalMinor, o.currency)} — {o.shippingMethodName}{o.status === "confirmed_unpaid" ? ` — ${o.paymentProvider === "cod" ? "collect cash on delivery" : "unpaid (pay later)"}` : ""}</span>
              <ShipForm orderId={o.id} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
