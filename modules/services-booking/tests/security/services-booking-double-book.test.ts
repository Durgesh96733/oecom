import { describe, expect, it } from "vitest";
import { POST as createSlots } from "@/app/api/admin/booking-slots/route";
import { db } from "@/lib/db";
import { STORE_CURRENCY } from "@/lib/store";
import { takePlace } from "@/modules/services-booking/slots";
import { addToCart, createUser, placeOrderWith, product, req, signIn, step } from "../helpers";
import { booker, H, service, slot } from "./services-booking-fixtures";

const code = async (r: Response) => ((await r.json()) as { code?: string }).code;

describe("SVC-01 a slot's places cannot be booked twice", () => {
  it("two customers racing for a one-to-one slot: one booking, one refusal", async () => {
    const svc = await service();
    const s = await slot(svc.id);
    const [a, b] = [await booker(svc.id, s.id), await booker(svc.id, s.id)];
    const results = await Promise.all([placeOrderWith(a.cookie), placeOrderWith(b.cookie)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await db.bookingSlot.findUniqueOrThrow({ where: { id: s.id } })).booked).toBe(1);
    expect(await db.booking.count({ where: { slotId: s.id } })).toBe(1);
  });

  it("takePlace() refuses a full slot even with a stale read", async () => {
    const s = await slot((await service()).id, { capacity: 1, booked: 1 });
    await expect(db.$transaction((tx) => takePlace(tx, s.id))).rejects.toMatchObject({ status: 409 });
  });

  it("another service's slot, past, too-soon, closed and full slots are refused at the step", async () => {
    const svc = await service();
    const u = await createUser();
    const cookie = await addToCart(svc.id, 1, await signIn(u.email));
    for (const id of ["cart-review", "account"]) expect((await step(id, {}, cookie)).status).toBe(200);
    const bad = [
      await slot((await service()).id),
      await slot(svc.id, { startsAt: new Date(Date.now() - H) }),
      await slot(svc.id, { startsAt: new Date(Date.now() + 30 * 60_000) }),
      await slot(svc.id, { active: false }),
      await slot(svc.id, { booked: 1 }),
      await slot(svc.id, { startsAt: new Date(Date.now() + 70 * 86_400_000) }),
    ];
    for (const b of bad) {
      const r = await step("booking-slot", { slotId: b.id }, cookie);
      expect(r.status).toBe(400);
      expect(await code(r)).toBe("slot_unavailable");
    }
    expect((await step("booking-slot", { slotId: (await slot(svc.id)).id }, cookie)).status).toBe(200);
  });

  it("quantity above 1 and two services in one cart are refused", async () => {
    const [s1, s2] = [await service(), await service()];
    const cookie = await signIn((await createUser()).email);
    await expect(addToCart(s1.id, 3, cookie)).rejects.toThrow(/400/);
    const two = await addToCart(s2.id, 1, await addToCart(s1.id, 1, cookie));
    for (const id of ["cart-review", "account"]) expect((await step(id, {}, two)).status).toBe(200);
    const r = await step("booking-slot", { slotId: (await slot(s1.id)).id }, two);
    expect(r.status).toBe(400);
    expect(await code(r)).toBe("service_cart");
  });

  it("a slot taken after the step stops the order at placement", async () => {
    const svc = await service();
    const s = await slot(svc.id);
    const b = await booker(svc.id, s.id);
    await db.bookingSlot.update({ where: { id: s.id }, data: { booked: 1 } });
    expect((await placeOrderWith(b.cookie)).status).toBe(409);
    expect(await db.order.count({ where: { userId: b.u.id } })).toBe(0);
  });

  it("only the store admin with 2FA creates slots, with the owner's length and buffer (audited)", async () => {
    const svc = await service();
    const admin = await createUser({ role: "admin" });
    const cookie = await signIn(admin.email);
    const make = (body: unknown, c = cookie) => createSlots(req("POST", "/api/admin/booking-slots", { body, cookie: c }));
    const ok = { productId: svc.id, startsAt: new Date(Date.now() + 26 * H).toISOString(), count: 3 };
    expect((await make(ok, await signIn((await createUser()).email))).status).toBe(403);
    expect((await make(ok)).status).toBe(403);
    await db.user.update({ where: { id: admin.id }, data: { twoFactorEnabled: true } });
    for (const bad of [{ ...ok, count: 0 }, { ...ok, count: 51 }, { ...ok, capacity: 0 }, { ...ok, startsAt: new Date(Date.now() - H).toISOString() }, { ...ok, booked: 1 }]) expect((await make(bad)).status).toBe(400);
    expect((await make({ ...ok, productId: (await product({ kind: "physical", currency: STORE_CURRENCY })).id })).status).toBe(404);
    expect((await make(ok)).status).toBe(200);
    const rows = await db.bookingSlot.findMany({ where: { productId: svc.id }, orderBy: { startsAt: "asc" } });
    expect(rows).toHaveLength(3);
    const { BUFFER_MINUTES, SLOT_MINUTES } = await import("@/modules/services-booking/settings");
    expect(rows[1]!.startsAt.getTime() - rows[0]!.startsAt.getTime()).toBe((SLOT_MINUTES + BUFFER_MINUTES) * 60_000);
    expect(rows[0]!.endsAt.getTime() - rows[0]!.startsAt.getTime()).toBe(SLOT_MINUTES * 60_000);
    expect(await db.auditLog.count({ where: { action: "module.services-booking.slots_created", target: `product:${svc.id}` } })).toBe(1);
  });
});
