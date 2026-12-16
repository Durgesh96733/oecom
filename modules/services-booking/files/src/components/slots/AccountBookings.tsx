import BookingActions from "@/components/client/BookingActions";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { formatWindow } from "@/lib/store-time";
import { CHANGE_CUTOFF_HOURS } from "@/modules/services-booking/settings";
import { openSlots } from "@/modules/services-booking/slots";

/** The caller's own bookings (SVC-02: by the session's user id), with reschedule and cancel. */
export default async function AccountBookings() {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.guest) return null;
  const bookings = await db.booking.findMany({ where: { userId: actor.id, status: { in: ["held", "confirmed"] } }, include: { slot: true }, orderBy: { createdAt: "desc" }, take: 20 });
  if (bookings.length === 0) return null;
  const names = await db.product.findMany({ where: { id: { in: bookings.map((b) => b.productId) } }, select: { id: true, name: true } });
  const cutoff = Date.now() + CHANGE_CUTOFF_HOURS * 3_600_000;
  const rows = await Promise.all(bookings.map(async (b) => ({
    id: b.id,
    name: names.find((n) => n.id === b.productId)?.name ?? "Service",
    when: formatWindow(b.slot.startsAt, b.slot.endsAt),
    status: b.status,
    changeable: b.status === "confirmed" && b.slot.startsAt.getTime() > cutoff,
    options: b.status === "confirmed" && b.slot.startsAt.getTime() > cutoff ? (await openSlots(db, b.productId, new Date(), 20)).filter((s) => s.id !== b.slotId).map((s) => ({ id: s.id, label: s.label })) : [],
  })));
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Your bookings</h2>
      <ul className="mt-3 divide-y divide-line text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 py-3">
            <span>{r.name} · {r.when} · {r.status === "held" ? "awaiting payment" : "confirmed"}</span>
            {r.changeable && <BookingActions id={r.id} options={r.options} />}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">You can change or cancel a booking up to {CHANGE_CUTOFF_HOURS} hours before it starts.</p>
    </section>
  );
}
