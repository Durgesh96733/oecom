import { describe, expect, it } from "vitest";
import { POST as createSlot } from "@/app/api/admin/delivery-slots/route";
import { db } from "@/lib/db";
import { STORE_CURRENCY } from "@/lib/store";
import { DELIVERY_SLOTS } from "@/modules/perishable-goods/settings";
import { takePlace } from "@/modules/perishable-goods/slots";
import { addToCart, completeAllSteps, createUser, placeOrderWith, product, req, signIn, step } from "../helpers";

const H = 3_600_000;
const slot = (over: Partial<{ startsAt: Date; endsAt: Date; capacity: number; booked: number; active: boolean }> = {}) => {
  const startsAt = over.startsAt ?? new Date(Date.now() + 30 * H);
  return db.deliverySlot.create({ data: { startsAt, endsAt: over.endsAt ?? new Date(startsAt.getTime() + 3 * H), capacity: over.capacity ?? 5, booked: over.booked ?? 0, active: over.active ?? true } });
};
const fresh = (over: Partial<{ bestBefore: Date | null }> = {}) =>
  product({ kind: "perishable", currency: STORE_CURRENCY, stock: null, priceMinor: 900 }).then((p) => db.product.update({ where: { id: p.id }, data: { bestBefore: over.bestBefore === undefined ? new Date(Date.now() + 10 * 86_400 * 1000) : over.bestBefore } }));
async function shopper(productId?: string) {
  const u = await createUser();
  const cookie = await addToCart(productId ?? (await fresh()).id, 1, await signIn(u.email));
  return { u, cookie };
}
const choose = (cookie: string, slotId: string) => step("delivery-slot", { slotId }, cookie);
const code = async (r: Response) => ((await r.json()) as { code?: string }).code;

describe("PER-01 best-before dates and delivery windows", () => {
  it("items within a day of their best-before date cannot be added", async () => {
    const old = await fresh({ bestBefore: new Date(Date.now() + 12 * H) });
    await expect(addToCart(old.id, 1, await signIn((await createUser()).email))).rejects.toThrow(/400/);
  });

  it.skipIf(!DELIVERY_SLOTS)("full, closed, too-soon, too-far and unknown windows are refused at the step", async () => {
    const s = await shopper();
    await completeAllSteps(s.cookie, { currency: STORE_CURRENCY });
    const bad = [
      await slot({ capacity: 2, booked: 2 }),
      await slot({ active: false }),
      await slot({ startsAt: new Date(Date.now() + 30 * 60_000) }),
      await slot({ startsAt: new Date(Date.now() - 2 * H) }),
      await slot({ startsAt: new Date(Date.now() + 15 * 86_400_000) }),
    ];
    for (const b of bad) {
      const r = await choose(s.cookie, b.id);
      expect(r.status).toBe(400);
      expect(await code(r)).toBe("slot_unavailable");
    }
    expect((await choose(s.cookie, "nope")).status).toBe(400);
    expect((await step("delivery-slot", { slotId: (await slot()).id, startsAt: "x" }, s.cookie)).status).toBe(400);
  });

  it.skipIf(!DELIVERY_SLOTS)("a window that ends after an item's best-before date is refused", async () => {
    const p = await fresh({ bestBefore: new Date(Date.now() + 40 * H) });
    const s = await shopper(p.id);
    await completeAllSteps(s.cookie, { currency: STORE_CURRENCY });
    const late = await slot({ startsAt: new Date(Date.now() + 48 * H) });
    expect((await choose(s.cookie, late.id)).status).toBe(400);
    expect((await choose(s.cookie, (await slot({ startsAt: new Date(Date.now() + 26 * H) })).id)).status).toBe(200);
  });

  it.skipIf(!DELIVERY_SLOTS)("the last place cannot be taken twice: two racing orders, one gets it", async () => {
    const last = await slot({ capacity: 1 });
    const [a, b] = [await shopper(), await shopper()];
    for (const s of [a, b]) await completeAllSteps(s.cookie, { currency: STORE_CURRENCY, slotId: last.id });
    const results = await Promise.all([placeOrderWith(a.cookie), placeOrderWith(b.cookie)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await db.deliverySlot.findUniqueOrThrow({ where: { id: last.id } })).booked).toBe(1);
  });

  it.skipIf(!DELIVERY_SLOTS)("takePlace() refuses the last place even with a stale read; the window is copied onto the order", async () => {
    const s1 = await slot({ capacity: 1, booked: 1 });
    await expect(db.$transaction((tx) => takePlace(tx, s1.id))).rejects.toMatchObject({ status: 409 });
    const s = await shopper();
    const w = await slot();
    await completeAllSteps(s.cookie, { currency: STORE_CURRENCY, slotId: w.id });
    expect((await placeOrderWith(s.cookie)).status).toBe(200);
    const o = await db.order.findFirstOrThrow({ where: { userId: s.u.id } });
    expect(o.deliverySlotId).toBe(w.id);
    expect(o.deliveryWindow).toMatch(/\d{2}:\d{2}–\d{2}:\d{2}/);
  });

  it.skipIf(!DELIVERY_SLOTS)("a window that filled up after the step stops the order at placement", async () => {
    const w = await slot({ capacity: 3 });
    const s = await shopper();
    await completeAllSteps(s.cookie, { currency: STORE_CURRENCY, slotId: w.id });
    await db.deliverySlot.update({ where: { id: w.id }, data: { booked: 3 } });
    const r = await placeOrderWith(s.cookie);
    expect(r.status).toBe(409);
    expect(await db.order.count({ where: { userId: s.u.id } })).toBe(0);
  });

  it("only the store admin with 2FA adds windows, and only sensible ones (audited)", async () => {
    const admin = await createUser({ role: "admin" });
    const cookie = await signIn(admin.email);
    const add = (body: unknown, c = cookie) => createSlot(req("POST", "/api/admin/delivery-slots", { body, cookie: c }));
    const start = new Date(Date.now() + 30 * H);
    const ok = { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3 * H).toISOString(), capacity: 10 };
    expect((await add(ok, await signIn((await createUser()).email))).status).toBe(403);
    expect((await add(ok)).status).toBe(403); // no 2FA
    await db.user.update({ where: { id: admin.id }, data: { twoFactorEnabled: true } });
    for (const bad of [
      { ...ok, capacity: 0 },
      { ...ok, capacity: -5 },
      { ...ok, endsAt: ok.startsAt },
      { ...ok, startsAt: new Date(Date.now() - H).toISOString() },
      { ...ok, booked: 0 },
    ]) expect((await add(bad)).status).toBe(400);
    const r = await add(ok);
    expect(r.status).toBe(200);
    const { id } = (await r.json()) as { id: string };
    expect(await db.auditLog.count({ where: { action: "module.perishable-goods.slot_created", target: `delivery-slot:${id}` } })).toBe(1);
  });
});
