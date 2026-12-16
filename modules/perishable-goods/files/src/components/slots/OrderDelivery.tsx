import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** The delivery window booked for the caller's own order. */
export default async function OrderDelivery({ orderId }: { orderId: string }) {
  const { actor } = await pageContext();
  const o = await db.order.findUnique({ where: { id: orderId }, select: { userId: true, deliveryWindow: true } });
  if (!o?.deliveryWindow || !authorize(actor, "order:read", { type: "order", ownerId: o.userId })) return null;
  return <p className="rounded-card border border-line bg-surface p-4 text-sm">Delivery window: {o.deliveryWindow}</p>;
}
