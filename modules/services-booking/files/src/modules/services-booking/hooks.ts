import "server-only";
import type { StoreHooks } from "@/lib/hooks";
import { badRequest, conflict } from "@/lib/http/errors";
import { MAX_HELD_PER_CUSTOMER, SERVICE_KIND } from "./settings";
import { givePlaceBack, serviceOf, slotProblem, takePlace } from "./slots";

const chosenSlot = (stepData: Readonly<Record<string, unknown>>): string | null => {
  const s = stepData["booking-slot"] as { slotId?: unknown } | undefined;
  return typeof s?.slotId === "string" ? s.slotId : null;
};

const hooks: StoreHooks = {
  module: "services-booking",

  cartFacts(lines) {
    return lines.some((l) => l.kind === SERVICE_KIND) ? ["cart-has-service"] : [];
  },

  async validateLine(tx, line) {
    if (line.quantity <= 1) return;
    const p = await tx.product.findUnique({ where: { id: line.productId }, select: { kind: true } });
    if (p?.kind === SERVICE_KIND) throw badRequest("A booking is for one person. Please set the quantity to 1.", "service_quantity");
  },

  async beforePlaceOrder(tx, { actor, priced, stepData }) {
    const svc = await serviceOf(tx, priced.lines);
    if (!svc) return;
    if ("error" in svc) throw conflict(svc.error, "service_cart");
    const slotId = chosenSlot(stepData);
    if (!slotId) throw conflict("Please choose a time.", "step_out_of_order");
    const problem = await slotProblem(tx, slotId, svc.productId);
    if (problem) throw conflict(problem, "slot_unavailable");
    // SVC-03: lock the customer's row, then count the bookings they hold with unpaid orders.
    await tx.user.update({ where: { id: actor.id }, data: { updatedAt: new Date() }, select: { id: true } });
    if ((await tx.booking.count({ where: { userId: actor.id, status: "held" } })) >= MAX_HELD_PER_CUSTOMER) {
      throw conflict("You already have unpaid bookings. Please pay or wait for them to expire.", "too_many_held_bookings");
    }
  },

  async onOrderCreated(tx, { orderId, stepData, actor }) {
    const slotId = chosenSlot(stepData);
    if (!slotId || actor.kind !== "user") return;
    const lines = await tx.orderLine.findMany({ where: { orderId }, select: { productId: true, quantity: true } });
    const svc = await serviceOf(tx, lines);
    if (!svc || "error" in svc) return;
    await takePlace(tx, slotId);
    await tx.booking.create({ data: { orderId, userId: actor.id, productId: svc.productId, slotId, status: "held" } });
  },

  async onOrderPaid(tx, { orderId }) {
    await tx.booking.updateMany({ where: { orderId, status: "held" }, data: { status: "confirmed" } });
  },

  async onOrderReleased(tx, { orderId }) {
    const b = await tx.booking.findUnique({ where: { orderId } });
    if (!b || b.status === "cancelled") return;
    await tx.booking.update({ where: { id: b.id }, data: { status: "cancelled" } });
    await givePlaceBack(tx, b.slotId);
  },

  async exportData(tx, userId) {
    return { bookings: await tx.booking.findMany({ where: { userId }, select: { orderId: true, status: true, createdAt: true, slot: { select: { startsAt: true, endsAt: true } } } }) };
  },

  policies: {
    "booking:read": (a, r) => a.kind === "user" && !a.guest && r.ownerId === a.id,
    "booking:change": (a, r) => a.kind === "user" && !a.guest && r.ownerId === a.id,
  },
};

export default hooks;
