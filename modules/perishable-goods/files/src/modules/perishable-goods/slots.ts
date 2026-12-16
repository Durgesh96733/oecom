import "server-only";
import type { Tx } from "@/lib/db";
import { conflict } from "@/lib/http/errors";
import { formatWindow } from "@/lib/store-time";
import { HORIZON_DAYS, LEAD_MINUTES, MIN_SHELF_DAYS } from "./settings";

const DAY = 86_400_000;
export const earliestStart = (now: Date) => new Date(now.getTime() + LEAD_MINUTES * 60_000);
export const latestStart = (now: Date) => new Date(now.getTime() + HORIZON_DAYS * DAY);

/** Windows a customer can choose now: active, in range, not full. */
export async function openSlots(tx: Tx, now = new Date()) {
  const slots = await tx.deliverySlot.findMany({ where: { active: true, startsAt: { gte: earliestStart(now), lte: latestStart(now) } }, orderBy: { startsAt: "asc" }, take: 100 });
  return slots.filter((s) => s.booked < s.capacity).map((s) => ({ ...s, label: formatWindow(s.startsAt, s.endsAt), left: s.capacity - s.booked }));
}

/** The earliest best-before date among the perishable products, or null. */
export async function earliestBestBefore(tx: Tx, productIds: readonly string[]): Promise<Date | null> {
  const ps = await tx.product.findMany({ where: { id: { in: [...productIds] }, kind: "perishable", bestBefore: { not: null } }, select: { bestBefore: true } });
  const dates = ps.flatMap((p) => (p.bestBefore ? [p.bestBefore.getTime()] : []));
  return dates.length ? new Date(Math.min(...dates)) : null;
}

/** Why this window cannot be used for these products now (null = it can). Server data only. */
export async function slotProblem(tx: Tx, slotId: string, productIds: readonly string[], now = new Date()): Promise<string | null> {
  const s = await tx.deliverySlot.findUnique({ where: { id: slotId } });
  if (!s || !s.active) return "That delivery window is not available.";
  if (s.startsAt < earliestStart(now)) return "That delivery window is too soon. Please choose a later one.";
  if (s.startsAt > latestStart(now)) return "That delivery window is too far ahead.";
  if (s.booked >= s.capacity) return "That delivery window is full. Please choose another one.";
  const bb = await earliestBestBefore(tx, productIds);
  if (bb && bb < s.endsAt) return "An item in your cart would pass its best-before date before that window. Please choose an earlier one.";
  return null;
}

/** Items must still be good when they arrive: after the window, or tomorrow without one. */
export async function assertFresh(tx: Tx, productIds: readonly string[], deliverBy: Date): Promise<void> {
  const bb = await earliestBestBefore(tx, productIds);
  if (bb && bb < deliverBy) throw conflict("An item in your cart is too close to its best-before date.", "too_close_to_best_before");
}

export const minShelfDate = (now = new Date()) => new Date(now.getTime() + MIN_SHELF_DAYS * DAY);

/**
 * PER-01: takes one place in the window. Conditional on `booked < capacity` at the moment it runs,
 * so two orders cannot both take the last place; the loser's whole order rolls back.
 */
export async function takePlace(tx: Tx, slotId: string): Promise<void> {
  const s = await tx.deliverySlot.findUnique({ where: { id: slotId }, select: { capacity: true } });
  const r = s ? await tx.deliverySlot.updateMany({ where: { id: slotId, active: true, booked: { lt: s.capacity } }, data: { booked: { increment: 1 } } }) : { count: 0 };
  if (r.count !== 1) throw conflict("That delivery window has just filled up. Please choose another one.", "slot_full");
}

export async function givePlaceBack(tx: Tx, slotId: string): Promise<void> {
  await tx.deliverySlot.updateMany({ where: { id: slotId, booked: { gt: 0 } }, data: { booked: { decrement: 1 } } });
}
