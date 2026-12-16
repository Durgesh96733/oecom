import "server-only";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/http/errors";
import { authorize } from "@/lib/policy";
import type { Actor } from "@/lib/session";
import { formatWindow } from "@/lib/store-time";
import { CHANGE_CUTOFF_HOURS } from "./settings";
import { givePlaceBack, slotProblem, takePlace } from "./slots";

/** SVC-02: the caller's own booking or "not found" (never "forbidden": no existence oracle). */
export async function ownBooking(actor: Actor, id: string, verb: "read" | "change") {
  const b = await db.booking.findUnique({ where: { id }, include: { slot: true } });
  if (!b || !authorize(actor, `booking:${verb}`, { type: "module", kind: "booking", ownerId: b.userId })) throw notFound();
  return b;
}

const changeable = (b: { status: string; slot: { startsAt: Date } }, now = new Date()) => {
  if (b.status !== "confirmed") throw conflict("Only confirmed bookings can be changed.", "not_confirmed");
  if (b.slot.startsAt.getTime() - now.getTime() < CHANGE_CUTOFF_HOURS * 3_600_000) throw conflict(`Bookings can be changed up to ${CHANGE_CUTOFF_HOURS} hours before they start.`, "too_late");
};

export async function viewBooking(actor: Actor, id: string) {
  const b = await ownBooking(actor, id, "read");
  return { id: b.id, status: b.status, when: formatWindow(b.slot.startsAt, b.slot.endsAt), startsAt: b.slot.startsAt.toISOString() };
}

/** Takes the new place first (atomically), then gives the old one back, in one transaction. */
export async function reschedule(actor: Actor & { kind: "user" }, id: string, slotId: string, ip: string) {
  const b = await ownBooking(actor, id, "change");
  changeable(b);
  if (slotId === b.slotId) return { status: b.status };
  return db.$transaction(async (tx) => {
    const fresh = await tx.booking.findUniqueOrThrow({ where: { id: b.id }, include: { slot: true } });
    changeable(fresh);
    const problem = await slotProblem(tx, slotId, fresh.productId);
    if (problem) throw conflict(problem, "slot_unavailable");
    await takePlace(tx, slotId);
    await givePlaceBack(tx, fresh.slotId);
    const r = await tx.booking.updateMany({ where: { id: fresh.id, slotId: fresh.slotId, status: "confirmed" }, data: { slotId } });
    if (r.count !== 1) throw conflict("This booking was changed meanwhile. Please reload.", "stale");
    await audit({ actor, action: "module.services-booking.rescheduled", target: `booking:${fresh.id}`, detail: { from: fresh.slotId, to: slotId }, ip }, tx);
    return { status: "confirmed" };
  });
}

/** Cancels the caller's booking; the place goes back. Paid bookings are flagged for a refund (not automatic). */
export async function cancel(actor: Actor & { kind: "user" }, id: string, ip: string) {
  const b = await ownBooking(actor, id, "change");
  changeable(b);
  return db.$transaction(async (tx) => {
    const r = await tx.booking.updateMany({ where: { id: b.id, status: "confirmed" }, data: { status: "cancelled" } });
    if (r.count !== 1) throw conflict("This booking was changed meanwhile. Please reload.", "stale");
    await givePlaceBack(tx, b.slotId);
    await audit({ actor, action: "module.services-booking.refund_needed", target: `order:${b.orderId}`, detail: { booking: b.id }, ip }, tx);
    return { status: "cancelled" };
  });
}
