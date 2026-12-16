import BookingSlotForm from "@/components/client/BookingSlotForm";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { formatWindow } from "@/lib/store-time";
import { BUFFER_MINUTES, SERVICE_KIND, SLOT_MINUTES } from "@/modules/services-booking/settings";

/** Upcoming slots and bookings per service. Re-checks admin access itself. */
export default async function AdminBookingSlots() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const services = await db.product.findMany({ where: { kind: SERVICE_KIND, active: true }, select: { id: true, name: true }, take: 50 });
  const slots = await db.bookingSlot.findMany({ where: { endsAt: { gte: new Date() }, booked: { gt: 0 } }, orderBy: { startsAt: "asc" }, take: 40 });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Bookings</h2>
      <p className="mt-1 text-xs text-muted">New slots: {SLOT_MINUTES} minutes each, {BUFFER_MINUTES} minutes apart.</p>
      <div className="mt-3"><BookingSlotForm services={services} /></div>
      <ul className="mt-4 divide-y divide-line text-sm">
        {slots.map((s) => <li key={s.id} className="py-2">{services.find((x) => x.id === s.productId)?.name} · {formatWindow(s.startsAt, s.endsAt)} · {s.booked}/{s.capacity} booked</li>)}
      </ul>
    </section>
  );
}
