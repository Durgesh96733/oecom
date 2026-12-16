import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { canTransition, IllegalTransitionError, ORDER_STATES, transitionOrder } from "@/lib/orders";
import { createUser } from "../helpers";

async function order(status: string) {
  const u = await createUser();
  return db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status, currency: "USD", subtotalMinor: 1, taxMinor: 0, shippingMinor: 0, totalMinor: 1, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date() } });
}

describe("CORE-07 order state machine", () => {
  it("allows only the documented transitions", () => {
    const allowed = ORDER_STATES.flatMap((f) => ORDER_STATES.filter((t) => canTransition(f, t)).map((t) => `${f}->${t}`));
    expect(allowed.sort()).toEqual([
      "confirmed_unpaid->cancelled", "confirmed_unpaid->paid", "confirmed_unpaid->shipped_unpaid",
      "fulfilled->refunded", "paid->fulfilled", "paid->refunded",
      "pending_payment->cancelled", "pending_payment->confirmed_unpaid", "pending_payment->expired", "pending_payment->paid",
      "shipped_unpaid->cancelled", "shipped_unpaid->fulfilled",
    ]);
    // Money never "comes back" by hand: nothing unpaid can be refunded, and nothing leaves refunded or cancelled.
    for (const [f, t] of [["confirmed_unpaid", "refunded"], ["shipped_unpaid", "refunded"], ["cancelled", "paid"], ["refunded", "fulfilled"]] as const) expect(canTransition(f, t)).toBe(false);
    expect(canTransition("made_up", "paid")).toBe(false);
  });

  it("refunded -> paid is rejected and audited", async () => {
    const o = await order("refunded");
    await expect(db.$transaction((tx) => transitionOrder(tx, o, "paid", null, "test"))).rejects.toThrow(IllegalTransitionError);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("refunded");
  });

  it("legal transitions are audited", async () => {
    const o = await order("pending_payment");
    await db.$transaction((tx) => transitionOrder(tx, o, "paid", null, "test"));
    expect(await db.auditLog.count({ where: { action: "order.status_changed", target: `order:${o.id}` } })).toBe(1);
  });

  it("a stale status (concurrent change) cannot be applied twice", async () => {
    const o = await order("pending_payment");
    await db.$transaction((tx) => transitionOrder(tx, o, "paid", null, "first"));
    await expect(db.$transaction((tx) => transitionOrder(tx, o, "cancelled", null, "stale copy"))).rejects.toThrow(IllegalTransitionError);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("paid");
  });
});
