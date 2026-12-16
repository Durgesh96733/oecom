import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** Shipping address and tracking for an order. Re-checks order:read itself (defence in depth). */
export default async function OrderShipping({ orderId }: { orderId: string }) {
  const { actor } = await pageContext();
  const order = await db.order.findUnique({ where: { id: orderId }, include: { shipments: true } });
  if (!order || !authorize(actor, "order:read", { type: "order", ownerId: order.userId }) || !order.shippingAddress) return null;
  let a: Record<string, string>;
  try {
    a = JSON.parse(order.shippingAddress) as Record<string, string>;
  } catch {
    a = {};
  }
  return (
    <section className="rounded-card border border-line bg-surface p-6 text-sm">
      <h2 className="font-medium">Shipping</h2>
      <p className="mt-2">{a["fullName"]}<br />{a["line1"]}{a["line2"] ? <><br />{a["line2"]}</> : null}<br />{a["city"]} {a["postalCode"]}<br />{a["country"]}</p>
      {order.shippingMethodName && <p className="mt-2 text-muted">Method: {order.shippingMethodName}</p>}
      {order.shipments.map((s) => <p key={s.id} className="mt-2">Shipped with {s.carrier}, tracking {s.trackingNumber}</p>)}
    </section>
  );
}
