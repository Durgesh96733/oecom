import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { expireStaleOrders } from "@/lib/checkout/engine";
import { STORE_CURRENCY } from "@/lib/store";
import { DELIVERY_SLOTS, MAX_HELD_PER_CUSTOMER } from "@/modules/perishable-goods/settings";
import { addToCart, completeAllSteps, createUser, placeOrderWith, product, signIn } from "../helpers";

const perishable = () => product({ kind: "perishable", currency: STORE_CURRENCY, stock: null, priceMinor: 700 });

describe.skipIf(!DELIVERY_SLOTS)("PER-02 delivery windows cannot be hoarded", () => {
  it(`one customer holds at most ${MAX_HELD_PER_CUSTOMER} windows with unpaid orders`, async () => {
    const u = await createUser();
    let cookie = await signIn(u.email);
    for (let i = 0; i < MAX_HELD_PER_CUSTOMER; i++) {
      cookie = await addToCart((await perishable()).id, 1, cookie);
      await completeAllSteps(cookie, { currency: STORE_CURRENCY });
      expect((await placeOrderWith(cookie)).status).toBe(200);
    }
    cookie = await addToCart((await perishable()).id, 1, cookie);
    await completeAllSteps(cookie, { currency: STORE_CURRENCY });
    const r = await placeOrderWith(cookie);
    expect(r.status).toBe(409);
    expect(((await r.json()) as { code: string }).code).toBe("too_many_held_slots");
  });

  it("an unpaid order gives its place back when it expires", async () => {
    const start = new Date(Date.now() + 30 * 3_600_000);
    const w = await db.deliverySlot.create({ data: { startsAt: start, endsAt: new Date(start.getTime() + 3_600_000), capacity: 1 } });
    const u = await createUser();
    const cookie = await addToCart((await perishable()).id, 1, await signIn(u.email));
    await completeAllSteps(cookie, { currency: STORE_CURRENCY, slotId: w.id });
    expect((await placeOrderWith(cookie)).status).toBe(200);
    expect((await db.deliverySlot.findUniqueOrThrow({ where: { id: w.id } })).booked).toBe(1);
    await db.order.updateMany({ where: { userId: u.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expireStaleOrders();
    expect((await db.deliverySlot.findUniqueOrThrow({ where: { id: w.id } })).booked).toBe(0);
  });
});
