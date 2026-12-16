import { formatMoney } from "@/lib/money";

export interface OrderView {
  number: string;
  status: string;
  currency: string;
  totalMinor: number;
  discountMinor?: number;
  lines: { nameSnapshot: string; quantity: number; lineTotalMinor: number }[];
}

export default function OrderDetail({ order }: { order: OrderView }) {
  return (
    <div className="rounded-card border border-line bg-surface p-6">
      <h1 className="font-display text-2xl">Order {order.number}</h1>
      <p className="mt-1 text-sm text-muted">Status: {order.status.replace("_", " ")}</p>
      <ul className="mt-4 divide-y divide-line">
        {order.lines.map((l, i) => (
          <li key={i} className="flex justify-between py-2"><span>{l.quantity} × {l.nameSnapshot}</span><span>{formatMoney(l.lineTotalMinor, order.currency)}</span></li>
        ))}
      </ul>
      {order.discountMinor ? <p className="mt-4 text-right text-sm">Discount −{formatMoney(order.discountMinor, order.currency)}</p> : null}
      <p className="mt-4 text-right font-medium">Total {formatMoney(order.totalMinor, order.currency)}</p>
    </div>
  );
}
