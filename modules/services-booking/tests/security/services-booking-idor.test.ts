import { describe, expect, it } from "vitest";
import { DELETE, GET, PATCH } from "@/app/api/bookings/[id]/route";
import { db } from "@/lib/db";
import { createUser, params, req, signIn } from "../helpers";
import { confirmed, H, slot } from "./services-booking-fixtures";

const get = (cookie: string, id: string) => GET(req("GET", `/api/bookings/${id}`, { cookie }), params({ id }));
const move = (cookie: string, id: string, slotId: string) => PATCH(req("PATCH", `/api/bookings/${id}`, { body: { slotId }, cookie }), params({ id }));
const cancel = (cookie: string, id: string) => DELETE(req("DELETE", `/api/bookings/${id}`, { cookie }), params({ id }));

describe("SVC-02 customers act only on their own bookings", () => {
  it("another customer cannot read, move or cancel my booking (404, nothing changes)", async () => {
    const mine = await confirmed();
    const other = await signIn((await createUser()).email);
    const free = await slot(mine.svc.id, { capacity: 2 });
    expect((await get(other, mine.booking.id)).status).toBe(404);
    expect((await move(other, mine.booking.id, free.id)).status).toBe(404);
    expect((await cancel(other, mine.booking.id)).status).toBe(404);
    expect(await db.booking.findUniqueOrThrow({ where: { id: mine.booking.id } })).toMatchObject({ status: "confirmed", slotId: mine.slot.id });
    expect((await get("", mine.booking.id)).status).toBe(401);
  });

  it("the owner can move a booking: new place taken, old place given back, audited", async () => {
    const mine = await confirmed();
    const free = await slot(mine.svc.id, { capacity: 2 });
    expect((await get(mine.cookie, mine.booking.id)).status).toBe(200);
    expect((await move(mine.cookie, mine.booking.id, free.id)).status).toBe(200);
    expect((await db.bookingSlot.findUniqueOrThrow({ where: { id: mine.slot.id } })).booked).toBe(0);
    expect((await db.bookingSlot.findUniqueOrThrow({ where: { id: free.id } })).booked).toBe(1);
    expect(await db.auditLog.count({ where: { action: "module.services-booking.rescheduled", target: `booking:${mine.booking.id}` } })).toBe(1);
    // not into another service's slot, nor a full one
    const foreign = await confirmed();
    expect((await move(mine.cookie, mine.booking.id, foreign.slot.id)).status).toBe(409);
    expect((await move(mine.cookie, mine.booking.id, (await slot(mine.svc.id, { booked: 1 })).id)).status).toBe(409);
  });

  it("cancel gives the place back and flags the refund; nothing changes within 24 hours of the start", async () => {
    const mine = await confirmed();
    expect((await cancel(mine.cookie, mine.booking.id)).status).toBe(200);
    expect((await db.bookingSlot.findUniqueOrThrow({ where: { id: mine.slot.id } })).booked).toBe(0);
    expect(await db.auditLog.count({ where: { action: "module.services-booking.refund_needed", target: `order:${mine.booking.orderId}` } })).toBe(1);
    expect((await cancel(mine.cookie, mine.booking.id)).status).toBe(409);
    const soon = await confirmed(new Date(Date.now() + 5 * H));
    expect((await cancel(soon.cookie, soon.booking.id)).status).toBe(409);
    expect((await move(soon.cookie, soon.booking.id, (await slot(soon.svc.id)).id)).status).toBe(409);
  });
});
