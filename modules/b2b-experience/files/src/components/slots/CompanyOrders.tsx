import Link from "next/link";
import Reorder from "@/components/client/Reorder";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { membership } from "@/modules/b2b-experience/company";

/** The company's orders (all members), with invoices and "order again". Scoped by the viewer's own membership. */
export default async function CompanyOrders({ userId }: { userId: string }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.id !== userId) return null;
  const m = await membership(actor.id);
  if (!m || m.company.status !== "approved") return null;
  const orders = await db.order.findMany({ where: { companyId: m.companyId, status: { in: ["paid", "fulfilled", "refunded", "confirmed_unpaid", "shipped_unpaid"] } }, include: { lines: { select: { productId: true, variantId: true, quantity: true } } }, orderBy: { createdAt: "desc" }, take: 50 });
  return (
    <section>
      <h2 className="mb-4 text-lg font-medium">Company orders and invoices</h2>
      {orders.length === 0 ? <p className="text-muted">No company orders yet.</p> : (
        <ul className="divide-y divide-line rounded-card border border-line bg-surface text-sm">
          {orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <span>{o.number}{o.poNumber ? ` · PO ${o.poNumber}` : ""} · {o.status} · {formatMoney(o.totalMinor, o.currency)}</span>
              <span className="flex items-center gap-3">
                <Link className="underline" href={`/account/invoices/${o.id}`}>Invoice</Link>
                <Reorder lines={o.lines} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
