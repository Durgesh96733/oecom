import { describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { paymentProvider } from "@/lib/payments/provider";
import { addToCart, completeSteps, createUser, placeOrderVia, product, signIn } from "../helpers";
import { pendingPlanOrder, planProduct, start } from "./subscriptions-fixtures";

// This file runs with a 14-day free trial configured, whatever the owner chose.
vi.mock("@/generated/settings", async (orig) => ({ SETTINGS: { ...((await orig()) as { SETTINGS: Record<string, unknown> }).SETTINGS, trialDays: 14 } }));
const hooks = (await import("@/modules/subscriptions/hooks")).default;

async function buyer() {
  const u = await createUser();
  return { u, cookie: await signIn(u.email) };
}

describe("SUB-04 the recurring checkout is built only from server data", () => {
  it("price, interval and trial come from the database and settings; nothing from the request", async () => {
    const { product: p } = await planProduct({ interval: "quarterly", priceMinor: 4_200 });
    const { cookie } = await buyer();
    const spy = vi.spyOn(paymentProvider(), "createCheckout");
    const c = await addToCart(p.id, 1, cookie);
    await completeSteps(c);
    const res = await placeOrderVia(c);
    expect(res.status).toBe(200);
    const req = spy.mock.calls.at(-1)?.[0];
    expect(req?.recurring).toEqual({ interval: "month", intervalCount: 3, trialDays: 14 });
    expect(req?.lines).toEqual([{ name: p.name, unitPriceMinor: 4_200, quantity: 1 }]);
    spy.mockRestore();
  });

  it("an ordinary order is not recurring", async () => {
    const p = await product({ priceMinor: 900 });
    const { cookie } = await buyer();
    const spy = vi.spyOn(paymentProvider(), "createCheckout");
    const c = await addToCart(p.id, 1, cookie);
    await completeSteps(c);
    expect((await placeOrderVia(c)).status).toBe(200);
    expect(spy.mock.calls.at(-1)?.[0].recurring ?? null).toBeNull();
    spy.mockRestore();
  });

  it("a plan cannot be added more than once, or when inactive", async () => {
    const { product: p } = await planProduct();
    await expect(addToCart(p.id, 2)).rejects.toThrow(/400/);
    const { product: off } = await planProduct({ active: false });
    await expect(addToCart(off.id, 1)).rejects.toThrow(/400/);
  });

  it("a plan with other items is refused when the order is placed (and no order is left behind)", async () => {
    const { product: p } = await planProduct();
    const other = await product({ priceMinor: 500 });
    const { u, cookie } = await buyer();
    let c = await addToCart(p.id, 1, cookie);
    c = await addToCart(other.id, 1, c);
    await completeSteps(c);
    const res = await placeOrderVia(c);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("plan_alone");
    expect(await db.order.count({ where: { userId: u.id } })).toBe(0);
  });

  it("a plan deactivated after it was added is refused at order time", async () => {
    const { product: p, plan } = await planProduct();
    const { cookie } = await buyer();
    const c = await addToCart(p.id, 1, cookie);
    await completeSteps(c);
    await db.plan.update({ where: { id: plan.id }, data: { active: false } });
    expect((await placeOrderVia(c)).status).toBe(400);
  });

  it("with a trial configured, only a plan order may start with a 0 payment, and it starts as a trial", async () => {
    const u = await createUser();
    const { product: p } = await planProduct();
    const order = await pendingPlanOrder(u.id, p.id);
    expect((await start(order, 1_500)).outcome).toBe("rejected");
    const order2 = await pendingPlanOrder(u.id, p.id);
    expect((await start(order2, 0)).outcome).toBe("applied");
    expect((await db.subscription.findUniqueOrThrow({ where: { firstOrderId: order2.id } })).status).toBe("trialing");
    expect(await hooks.expectedFirstPaymentMinor!(db, (await pendingPlanOrder(u.id, (await product()).id)).id)).toBeNull();
  });
});
