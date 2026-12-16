import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { formatWindow } from "@/lib/store-time";

/** The booked time of the caller's own order. */
export default async function OrderBooking({ orderId }: { orderId: string }) {
  const { actor } = await pageContext();
  const b = await db.booking.findUnique({ where: { orderId }, include: { slot: true } });
  if (!b || !authorize(actor, "order:read", { type: "order", ownerId: b.userId })) return null;
  return <p className="rounded-card border border-line bg-surface p-4 text-sm">Booked time: {formatWindow(b.slot.startsAt, b.slot.endsAt)} ({b.status === "held" ? "held until paid" : b.status})</p>;
}
