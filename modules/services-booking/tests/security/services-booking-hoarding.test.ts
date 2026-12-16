import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { expireStaleOrders } from "@/lib/checkout/engine";
import { STORE_CURRENCY } from "@/lib/store";
import { MAX_HELD_PER_CUSTOMER } from "@/modules/services-booking/settings";
import { addToCart, completeAllSteps, createUser, placeOrderWith, signIn } from "../helpers";
import { service, slot } from "./services-booking-fixtures";

describe("SVC-03 slots cannot be hoarded without paying", () => {
  it(`one customer holds at most ${MAX_HELD_PER_CUSTOMER} unpaid bookings`, async () => {
    const u = await createUser();
    let cookie = await signIn(u.email);
    for (let i = 0; i <= MAX_HELD_PER_CUSTOMER; i++) {
      const svc = await service();
      cookie = await addToCart(svc.id, 1, cookie);
      await completeAllSteps(cookie, { currency: STORE_CURRENCY, bookingSlotId: (await slot(svc.id)).id });
      const r = await placeOrderWith(cookie);
      if (i < MAX_HELD_PER_CUSTOMER) {
        expect(r.status).toBe(200);
        // the next order uses a fresh cart line set
        await db.cartLine.deleteMany({ where: { cart: { userId: u.id } } });
      } else {
        expect(r.status).toBe(409);
        expect(((await r.json()) as { code: string }).code).toBe("too_many_held_bookings");
      }
    }
  });

  it("an unpaid booking expires and gives its place back", async () => {
    const svc = await service();
    const s = await slot(svc.id);
    const u = await createUser();
    const cookie = await addToCart(svc.id, 1, await signIn(u.email));
    await completeAllSteps(cookie, { currency: STORE_CURRENCY, bookingSlotId: s.id });
    expect((await placeOrderWith(cookie)).status).toBe(200);
    expect((await db.bookingSlot.findUniqueOrThrow({ where: { id: s.id } })).booked).toBe(1);
    await db.order.updateMany({ where: { userId: u.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expireStaleOrders();
    expect((await db.bookingSlot.findUniqueOrThrow({ where: { id: s.id } })).booked).toBe(0);
    expect((await db.booking.findFirstOrThrow({ where: { userId: u.id } })).status).toBe("cancelled");
  });
});
