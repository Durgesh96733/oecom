import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { verifyGuestOrderToken } from "@/modules/b2c-experience/guest-link";

export const metadata: Metadata = { title: "Order status", robots: { index: false, follow: false } };

/**
 * D17: a guest's order, opened with the signed link from the order page. Without a valid, unexpired
 * token the order does not exist. Shows status, items and totals only — no address, no e-mail.
 */
export default async function OrderStatusPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string | string[] }> }) {
  const { id } = await params;
  const { t } = await searchParams;
  if (!/^[a-z0-9]{10,40}$/.test(id) || typeof t !== "string" || !verifyGuestOrderToken(id, t)) notFound();
  const order = await db.order.findUnique({ where: { id }, select: { number: true, status: true, currency: true, totalMinor: true, discountMinor: true, shippingMinor: true, lines: { select: { nameSnapshot: true, quantity: true, lineTotalMinor: true } } } });
  if (!order) notFound();
  return (
    <article className="mx-auto max-w-xl rounded-card border border-line bg-surface p-6">
      <h1 className="font-display text-2xl">Order {order.number}</h1>
      <p className="mt-1 text-sm">Status: {order.status.replace("_", " ")}</p>
      <ul className="mt-4 divide-y divide-line text-sm">
        {order.lines.map((l, i) => <li key={i} className="flex justify-between py-2"><span>{l.quantity} × {l.nameSnapshot}</span><span>{formatMoney(l.lineTotalMinor, order.currency)}</span></li>)}
      </ul>
      {order.discountMinor > 0 && <p className="mt-3 text-right text-sm">Discount −{formatMoney(order.discountMinor, order.currency)}</p>}
      <p className="mt-1 text-right text-sm">Shipping {formatMoney(order.shippingMinor, order.currency)}</p>
      <p className="mt-2 text-right font-medium">Total {formatMoney(order.totalMinor, order.currency)}</p>
    </article>
  );
}
