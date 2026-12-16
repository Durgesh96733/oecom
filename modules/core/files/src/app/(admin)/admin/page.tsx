import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { slotGroup } from "@/lib/slots";
import UnpaidOrders from "@/components/admin/UnpaidOrders";

export const metadata = { title: "Admin" };

export default async function AdminHome() {
  const [orders, products, recent] = await Promise.all([
    db.order.groupBy({ by: ["status"], _count: { _all: true } }),
    db.product.count(),
    db.order.findMany({ orderBy: { createdAt: "desc" }, take: 10, select: { number: true, status: true, totalMinor: true, currency: true } }),
  ]);
  return (
    <div className="flex flex-col gap-6">
    <div className="grid gap-6 md:grid-cols-2">
      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="font-medium">Orders by status</h2>
        <ul className="mt-3 text-sm">{orders.map((o) => <li key={o.status}>{o.status.replace("_", " ")}: {o._count._all}</li>)}</ul>
        <p className="mt-3 text-sm">Products: {products}</p>
      </section>
      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="font-medium">Recent orders</h2>
        <ul className="mt-3 text-sm">{recent.map((o) => <li key={o.number}>{o.number} — {o.status.replace("_", " ")} — {formatMoney(o.totalMinor, o.currency)}</li>)}</ul>
      </section>
    </div>
    <UnpaidOrders />
    {slotGroup("admin.", ["admin.nav"]).map(([key, Slot]) => <Slot key={key} />)}
    </div>
  );
}
