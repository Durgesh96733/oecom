import { notFound, redirect } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { STORE_NAME } from "@/lib/store";
import { gstInvoice } from "@/modules/region-in/invoice";

export const metadata = { title: "Tax invoice" };

/** Printable GST tax invoice (prices include GST; tax shown per line). Owner only; all text escaped by React. */
export default async function GstInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user") redirect("/sign-in?next=/account");
  const { id } = await params;
  if (!/^[a-z0-9]{10,40}$/.test(id)) notFound();
  const inv = await gstInvoice(actor, id);
  if (!inv) notFound();
  const m = (n: number) => formatMoney(n, inv.order.currency);
  const pct = (bp: number) => `${bp / 100}%`;
  return (
    <article className="mx-auto max-w-4xl rounded-card border border-line bg-surface p-8 text-sm print:border-0">
      <header className="flex flex-wrap justify-between gap-6">
        <div>
          <h1 className="font-display text-2xl">Tax invoice</h1>
          <p>Invoice no. {inv.order.gstInvoiceNumber}</p>
          <p>Date: {(inv.order.gstInvoiceDate ?? inv.order.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })} · Order {inv.order.number}</p>
        </div>
        <div className="text-right">
          <p className="font-medium">{STORE_NAME}</p>
          <p>GSTIN {inv.seller}</p>
          <p>Place of supply: {inv.placeOfSupplyName}</p>
          {inv.order.buyerGstin && <p>Buyer GSTIN {inv.order.buyerGstin}</p>}
        </div>
      </header>
      <table className="mt-8 w-full">
        <thead>
          <tr className="border-b border-line text-left">
            <th className="py-2">Item</th><th>HSN/SAC</th><th>Qty</th><th className="text-right">Taxable value</th><th className="text-right">Rate</th>
            {inv.intra ? <><th className="text-right">CGST</th><th className="text-right">SGST</th></> : <th className="text-right">IGST</th>}
            <th className="text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {inv.rows.map((r, i) => (
            <tr key={i} className="border-b border-line">
              <td className="py-2">{r.name}</td><td>{r.hsn ?? "—"}</td><td>{r.quantity}</td><td className="text-right">{m(r.taxable)}</td><td className="text-right">{pct(r.rateBp)}</td>
              {inv.intra ? <><td className="text-right">{m(r.cgst)}</td><td className="text-right">{m(r.sgst)}</td></> : <td className="text-right">{m(r.igst)}</td>}
              <td className="text-right">{m(r.gross)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-6 ml-auto w-72">
        <div className="flex justify-between"><dt>Taxable value</dt><dd>{m(inv.totals.taxable)}</dd></div>
        {inv.intra ? (
          <><div className="flex justify-between"><dt>CGST</dt><dd>{m(inv.totals.cgst)}</dd></div><div className="flex justify-between"><dt>SGST</dt><dd>{m(inv.totals.sgst)}</dd></div></>
        ) : (
          <div className="flex justify-between"><dt>IGST</dt><dd>{m(inv.totals.igst)}</dd></div>
        )}
        <div className="flex justify-between font-medium"><dt>Total (incl. GST)</dt><dd>{m(inv.totals.gross)}</dd></div>
      </dl>
    </article>
  );
}
