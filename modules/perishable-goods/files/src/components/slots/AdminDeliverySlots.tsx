import SlotAdminForm from "@/components/client/SlotAdminForm";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { formatWindow } from "@/lib/store-time";
import { DELIVERY_SLOTS } from "@/modules/perishable-goods/settings";

/** Upcoming delivery windows with their bookings. Re-checks admin access itself. */
export default async function AdminDeliverySlots() {
  const { actor } = await pageContext();
  if (!DELIVERY_SLOTS || !authorize(actor, "admin:access", { type: "admin" })) return null;
  const slots = await db.deliverySlot.findMany({ where: { endsAt: { gte: new Date() } }, orderBy: { startsAt: "asc" }, take: 60 });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Delivery windows</h2>
      <div className="mt-3"><SlotAdminForm url="/api/admin/delivery-slots" /></div>
      <ul className="mt-4 divide-y divide-line text-sm">
        {slots.map((s) => <li key={s.id} className="py-2">{formatWindow(s.startsAt, s.endsAt)} · {s.booked}/{s.capacity} booked{s.active ? "" : " · closed"}</li>)}
      </ul>
    </section>
  );
}
