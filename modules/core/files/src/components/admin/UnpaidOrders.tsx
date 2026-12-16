import OfflinePaymentForm from "@/components/client/OfflinePaymentForm";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";

/** Pay-later orders waiting for their payment (D16). Rendered only on the admin page (admin + 2FA). */
export default async function UnpaidOrders() {
  const orders = await db.order.findMany({ where: { status: { in: ["confirmed_unpaid", "shipped_unpaid"] } }, orderBy: { createdAt: "asc" }, take: 50 });
  if (orders.length === 0) return null;
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Waiting for payment (pay later)</h2>
      <ul className="mt-3 divide-y divide-line text-sm">
        {orders.map((o) => (
          <li key={o.id} className="flex flex-col gap-2 py-3">
            <span>
              {o.number} · {o.paymentProvider} · {o.status.replace("_", " ")} · {formatMoney(o.totalMinor, o.currency)}
              {o.paymentDueAt ? ` · due ${o.paymentDueAt.toISOString().slice(0, 10)}` : ""}
            </span>
            <OfflinePaymentForm orderId={o.id} totalMinor={o.totalMinor} totalLabel={formatMoney(o.totalMinor, o.currency)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
