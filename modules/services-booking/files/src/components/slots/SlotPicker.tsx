import { db } from "@/lib/db";
import { openSlots } from "@/modules/services-booking/slots";

/** Next free times on a service's page (display only; the time is chosen at checkout). */
export default async function SlotPicker({ product }: { product: { id: string; kind: string } }) {
  if (product.kind !== "service") return null;
  const slots = await openSlots(db, product.id, new Date(), 6);
  return (
    <div className="rounded-card border border-line bg-surface p-4 text-sm">
      <p className="font-medium">Next free times</p>
      {slots.length === 0 ? <p className="mt-1 text-muted">No free times at the moment.</p> : (
        <ul className="mt-1 grid gap-1 sm:grid-cols-2">{slots.map((s) => <li key={s.id}>{s.label}</li>)}</ul>
      )}
      <p className="mt-2 text-xs text-muted">You choose your time at checkout.</p>
    </div>
  );
}
