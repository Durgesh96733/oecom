import { db } from "@/lib/db";
import { STORE_CURRENCY } from "@/lib/store";
import { addToCart, completeAllSteps, createUser, placeOrderWith, product, req, signIn } from "../helpers";

export const H = 3_600_000;
export const service = () => product({ kind: "service", currency: STORE_CURRENCY, stock: null, priceMinor: 4_000 });
export const slot = async (productId: string, over: Partial<{ startsAt: Date; capacity: number; booked: number; active: boolean }> = {}) => {
  const startsAt = over.startsAt ?? new Date(Date.now() + 48 * H);
  return db.bookingSlot.create({ data: { productId, startsAt, endsAt: new Date(startsAt.getTime() + H), capacity: over.capacity ?? 1, booked: over.booked ?? 0, active: over.active ?? true } });
};

/** A verified customer at the end of checkout for `productId` in `slotId`. */
export async function booker(productId: string, slotId: string) {
  const u = await createUser();
  const cookie = await addToCart(productId, 1, await signIn(u.email));
  await completeAllSteps(cookie, { currency: STORE_CURRENCY, bookingSlotId: slotId });
  return { u, cookie };
}

/** A paid (confirmed) booking for a fresh customer; returns the booking and the customer's cookie. */
export async function confirmed(startsAt = new Date(Date.now() + 72 * H)) {
  const svc = await service();
  const s = await slot(svc.id, { startsAt, capacity: 3 });
  const b = await booker(svc.id, s.id);
  const { orderId } = (await (await placeOrderWith(b.cookie)).json()) as { orderId: string };
  const { POST } = await import("@/app/api/dev/test-payment/route");
  const paid = await POST(req("POST", "/api/dev/test-payment", { body: { orderId }, cookie: b.cookie }));
  if (!paid.ok) throw new Error(`payment failed ${paid.status}`);
  return { svc, slot: s, cookie: b.cookie, user: b.u, booking: await db.booking.findUniqueOrThrow({ where: { orderId } }) };
}
