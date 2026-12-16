import "server-only";
import type { Tx } from "@/lib/db";
import { conflict } from "@/lib/http/errors";
import { formatWindow } from "@/lib/store-time";
import { HORIZON_DAYS, LEAD_MINUTES, SERVICE_KIND } from "./settings";

export const earliestStart = (now: Date) => new Date(now.getTime() + LEAD_MINUTES * 60_000);
export const latestStart = (now: Date) => new Date(now.getTime() + HORIZON_DAYS * 86_400_000);

export async function openSlots(tx: Tx, productId: string, now = new Date(), take = 60) {
  const slots = await tx.bookingSlot.findMany({ where: { productId, active: true, startsAt: { gte: earliestStart(now), lte: latestStart(now) } }, orderBy: { startsAt: "asc" }, take: take * 2 });
  return slots.filter((s) => s.booked < s.capacity).slice(0, take).map((s) => ({ ...s, label: formatWindow(s.startsAt, s.endsAt), left: s.capacity - s.booked }));
}

/** The single service in a cart's lines (v0.1: at most one, quantity 1), or an error message. */
export async function serviceOf(tx: Tx, lines: readonly { productId: string; quantity: number }[]): Promise<{ productId: string } | { error: string } | null> {
  const services = await tx.product.findMany({ where: { id: { in: lines.map((l) => l.productId) }, kind: SERVICE_KIND }, select: { id: true } });
  const [only] = services;
  if (!only) return null;
  if (services.length > 1) return { error: "Please book one service per order." };
  const line = lines.find((l) => l.productId === only.id);
  if (line?.quantity !== 1) return { error: "A booking is for one person. Please set the quantity to 1." };
  return { productId: only.id };
}

export async function slotProblem(tx: Tx, slotId: string, productId: string, now = new Date()): Promise<string | null> {
  const s = await tx.bookingSlot.findUnique({ where: { id: slotId } });
  if (!s || !s.active || s.productId !== productId) return "That time is not available.";
  if (s.startsAt < earliestStart(now)) return "That time is too soon. Please choose a later one.";
  if (s.startsAt > latestStart(now)) return "That time is too far ahead.";
  if (s.booked >= s.capacity) return "That time is fully booked. Please choose another one.";
  return null;
}

/** SVC-01: one place, taken only while `booked < capacity` at the moment the update runs. */
export async function takePlace(tx: Tx, slotId: string): Promise<void> {
  const s = await tx.bookingSlot.findUnique({ where: { id: slotId }, select: { capacity: true } });
  const r = s ? await tx.bookingSlot.updateMany({ where: { id: slotId, active: true, booked: { lt: s.capacity } }, data: { booked: { increment: 1 } } }) : { count: 0 };
  if (r.count !== 1) throw conflict("That time has just been booked by someone else. Please choose another one.", "slot_full");
}

export async function givePlaceBack(tx: Tx, slotId: string): Promise<void> {
  await tx.bookingSlot.updateMany({ where: { id: slotId, booked: { gt: 0 } }, data: { booked: { decrement: 1 } } });
}
