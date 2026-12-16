import "server-only";
import type { StoreHooks } from "@/lib/hooks";
import { badRequest, conflict } from "@/lib/http/errors";
import { DELIVERY_SLOTS, MAX_HELD_PER_CUSTOMER } from "./settings";
import { assertFresh, givePlaceBack, minShelfDate, slotProblem, takePlace } from "./slots";
import { formatWindow } from "@/lib/store-time";

const chosenSlot = (stepData: Readonly<Record<string, unknown>>): string | null => {
  const s = stepData["delivery-slot"] as { slotId?: unknown } | undefined;
  return typeof s?.slotId === "string" ? s.slotId : null;
};

const hooks: StoreHooks = {
  module: "perishable-goods",

  cartFacts(lines) {
    if (!lines.some((l) => l.kind === "perishable")) return [];
    return DELIVERY_SLOTS ? ["cart-has-perishable", "needs-delivery-slot"] : ["cart-has-perishable"];
  },

  // Never sell what is (almost) past its best-before date.
  async validateLine(tx, line) {
    const p = await tx.product.findUnique({ where: { id: line.productId }, select: { kind: true, bestBefore: true } });
    if (p?.kind === "perishable" && p.bestBefore && p.bestBefore < minShelfDate()) throw badRequest("This item is too close to its best-before date to be sold.", "too_close_to_best_before");
  },

  async beforePlaceOrder(tx, { actor, priced, stepData }) {
    const ids = priced.lines.map((l) => l.productId);
    const perishable = await tx.product.count({ where: { id: { in: ids }, kind: "perishable" } });
    if (perishable === 0) return;
    if (!DELIVERY_SLOTS) {
      await assertFresh(tx, ids, minShelfDate());
      return;
    }
    const slotId = chosenSlot(stepData);
    if (!slotId) throw conflict("Please choose a delivery window.", "step_out_of_order");
    const problem = await slotProblem(tx, slotId, ids);
    if (problem) throw conflict(problem, "slot_unavailable");
    // PER-02: lock the customer's row, then count the windows they already hold with unpaid orders.
    await tx.user.update({ where: { id: actor.id }, data: { updatedAt: new Date() }, select: { id: true } });
    const held = await tx.order.count({ where: { userId: actor.id, status: "pending_payment", deliverySlotId: { not: null } } });
    if (held >= MAX_HELD_PER_CUSTOMER) throw conflict("You already have unpaid orders holding delivery windows. Please pay or wait for them to expire.", "too_many_held_slots");
  },

  async onOrderCreated(tx, { orderId, stepData }) {
    const slotId = chosenSlot(stepData);
    if (!DELIVERY_SLOTS || !slotId) return;
    const lines = await tx.orderLine.findMany({ where: { orderId }, select: { productId: true } });
    if ((await tx.product.count({ where: { id: { in: lines.map((l) => l.productId) }, kind: "perishable" } })) === 0) return;
    await takePlace(tx, slotId);
    const s = await tx.deliverySlot.findUniqueOrThrow({ where: { id: slotId } });
    await tx.order.update({ where: { id: orderId }, data: { deliverySlotId: s.id, deliveryWindow: formatWindow(s.startsAt, s.endsAt) } });
  },

  async onOrderReleased(tx, { orderId }) {
    const o = await tx.order.findUnique({ where: { id: orderId }, select: { deliverySlotId: true } });
    if (o?.deliverySlotId) await givePlaceBack(tx, o.deliverySlotId);
  },
};

export default hooks;
