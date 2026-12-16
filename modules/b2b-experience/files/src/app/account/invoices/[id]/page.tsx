import { notFound, redirect } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { STORE_NAME } from "@/lib/store";
import { companyOrder } from "@/modules/b2b-experience/invoice";

export const metadata = { title: "Invoice" };

/** Printable invoice for an order of the viewer's company. Everything is rendered as text (React escapes it). */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user") redirect("/sign-in?next=/account");
  const { id } = await params;
  if (!/^[a-z0-9]{10,40}$/.test(id)) notFound();
  const found = await companyOrder(actor, id);
  if (!found || !["paid", "fulfilled", "refunded", "confirmed_unpaid", "shipped_unpaid"].includes(found.order.status)) notFound();
  const unpaid = ["confirmed_unpaid", "shipped_unpaid"].includes(found.order.status);
  const { order, company } = found;
  return (
    <article className="mx-auto max-w-3xl rounded-card border border-line bg-surface p-8 print:border-0">
      <header className="flex justify-between gap-6">
        <div>
          <h1 className="font-display text-2xl">Invoice {order.number}</h1>
          <p className="text-sm text-muted">Date: {order.createdAt.toISOString().slice(0, 10)}</p>
          {order.poNumber && <p className="text-sm">PO: {order.poNumber}</p>}
          {order.status === "refunded" && <p className="text-sm text-red-700">Refunded</p>}
        </div>
        <div className="text-right text-sm">
          <p className="font-medium">{STORE_NAME}</p>
          <p>Bill to: {company.name}</p>
          {company.taxId && <p>Tax ID: {company.taxId}</p>}
        </div>
      </header>
      <table className="mt-8 w-full text-sm">
        <thead><tr className="border-b border-line text-left"><th className="py-2">Item</th><th>Qty</th><th className="text-right">Unit</th><th className="text-right">Total</th></tr></thead>
        <tbody>
          {order.lines.map((l) => (
            <tr key={l.id} className="border-b border-line"><td className="py-2">{l.nameSnapshot}</td><td>{l.quantity}</td><td className="text-right">{formatMoney(l.unitPriceMinor, order.currency)}</td><td className="text-right">{formatMoney(l.lineTotalMinor, order.currency)}</td></tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-6 ml-auto w-64 text-sm">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatMoney(order.subtotalMinor, order.currency)}</dd></div>
        {order.discountMinor > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>−{formatMoney(order.discountMinor, order.currency)}</dd></div>}
        <div className="flex justify-between"><dt>Shipping</dt><dd>{formatMoney(order.shippingMinor, order.currency)}</dd></div>
        <div className="flex justify-between"><dt>Tax</dt><dd>{formatMoney(order.taxMinor, order.currency)}</dd></div>
        <div className="flex justify-between font-medium"><dt>{unpaid ? "Amount due" : "Total paid"}</dt><dd>{formatMoney(order.totalMinor, order.currency)}</dd></div>
        {unpaid && order.paymentDueAt && <div className="flex justify-between"><dt>Due by</dt><dd>{order.paymentDueAt.toISOString().slice(0, 10)}</dd></div>}
      </dl>
    </article>
  );
}
