import "server-only";
import { badRequest, conflict } from "@/lib/http/errors";
import type { StoreHooks } from "@/lib/hooks";
import { methodsFor, shippingCost, storedAddress, storedMethod } from "./shipping";

const owns = (actor: { kind: string; id?: string }, ownerId: string | null) => actor.kind === "user" && ownerId !== null && actor.id === ownerId;

/**
 * physical-goods hooks. Everything here runs on the server inside core's transactions:
 * - variants: must belong to the product and be active; products with variants require one
 * - price and stock come from the variant row; stock is reserved with a conditional decrement
 * - shipping cost is computed from the stored method + address and the server-side subtotal
 * - the address and method are re-validated when the order is priced (the address step could
 *   have been completed before an owner disabled a method)
 */
const hooks: StoreHooks = {
  module: "physical-goods",
  variants: true,

  async validateLine(tx, line) {
    if (line.variantId === null) {
      const count = await tx.variant.count({ where: { productId: line.productId, active: true } });
      if (count > 0) throw badRequest("Please choose an option for this product.", "variant_required");
      return;
    }
    const v = await tx.variant.findUnique({ where: { id: line.variantId } });
    if (!v || v.productId !== line.productId || !v.active) throw badRequest("That option is not available.", "bad_variant");
  },

  async resolveLine(tx, line) {
    if (!line.variantId) {
      // The product gained options after this line was added: refuse the base price (RT-20).
      const count = await tx.variant.count({ where: { productId: line.productId, active: true } });
      return count > 0 ? { unitPriceMinor: 0, name: "An item in your cart now needs an option", variantName: null, active: false } : null;
    }
    const v = await tx.variant.findUnique({ where: { id: line.variantId }, include: { product: true } });
    if (!v || v.productId !== line.productId) return { unitPriceMinor: 0, name: "An item in your cart", variantName: null, active: false };
    return { unitPriceMinor: v.priceMinor ?? v.product.priceMinor, name: `${v.product.name} — ${v.name}`, variantName: v.name, active: v.active };
  },

  async reserveStock(tx, line) {
    if (!line.variantId) return false;
    const v = await tx.variant.findUnique({ where: { id: line.variantId } });
    if (!v) throw conflict("An item in your cart is no longer available.", "bad_variant");
    if (v.stock === null) return true;
    const r = await tx.variant.updateMany({ where: { id: v.id, stock: { gte: line.quantity } }, data: { stock: { decrement: line.quantity } } });
    if (r.count !== 1) throw conflict(`"${v.name}" is out of stock.`, "out_of_stock");
    return true;
  },

  async releaseStock(tx, line) {
    if (!line.variantId) return false;
    const v = await tx.variant.findUnique({ where: { id: line.variantId } });
    if (v && v.stock !== null) await tx.variant.update({ where: { id: v.id }, data: { stock: { increment: line.quantity } } });
    return true;
  },

  cartFacts(lines) {
    return lines.some((l) => l.kind === "physical" || l.kind === "perishable") ? ["cart-has-physical"] : [];
  },

  async adjust(tx, ctx) {
    if (!ctx.facts.has("cart-has-physical")) return {};
    const address = storedAddress(ctx.stepData);
    const chosen = storedMethod(ctx.stepData);
    if (!address || !chosen) return {};
    const allowed = await methodsFor(tx, address.country, ctx.currency);
    const method = allowed.find((m) => m.id === chosen.methodId);
    if (!method) throw badRequest("Your shipping method is no longer available. Please choose again.", "shipping_unavailable");
    return { shippingMinor: shippingCost(method, ctx.subtotalMinor) };
  },

  async onOrderCreated(tx, ctx) {
    const address = storedAddress(ctx.stepData);
    const chosen = storedMethod(ctx.stepData);
    if (!address || !chosen) return;
    const method = await tx.shippingMethod.findUnique({ where: { id: chosen.methodId } });
    await tx.order.update({ where: { id: ctx.orderId }, data: { shippingAddress: JSON.stringify(address.snapshot), shippingMethodName: method?.name ?? null } });
  },

  // Subscription boxes (D15): each renewal order ships to the address of the original order.
  async onOrderCopied(tx, { fromOrderId, toOrderId }) {
    const from = await tx.order.findUnique({ where: { id: fromOrderId }, select: { shippingAddress: true, shippingMethodName: true } });
    if (from?.shippingAddress) await tx.order.update({ where: { id: toOrderId }, data: { shippingAddress: from.shippingAddress, shippingMethodName: from.shippingMethodName } });
  },

  async exportData(tx, userId) {
    const addresses = await tx.address.findMany({ where: { userId }, select: { fullName: true, line1: true, line2: true, city: true, region: true, postalCode: true, country: true, phone: true, createdAt: true } });
    return { addresses };
  },

  async onAccountDeleted(tx, userId) {
    await tx.address.deleteMany({ where: { userId } });
    // Orders that still have to be delivered keep their address; finished ones keep only the country.
    const done = await tx.order.findMany({ where: { userId, status: { in: ["fulfilled", "refunded", "cancelled", "expired"] }, shippingAddress: { not: null } }, select: { id: true, shippingAddress: true } });
    for (const o of done) {
      let country: string | undefined;
      try {
        country = (JSON.parse(o.shippingAddress ?? "{}") as { country?: string }).country;
      } catch {
        country = undefined;
      }
      await tx.order.update({ where: { id: o.id }, data: { shippingAddress: JSON.stringify(country ? { country } : {}) } });
    }
  },

  policies: {
    "address:read": (a, r) => owns(a, r.ownerId),
    "address:update": (a, r) => owns(a, r.ownerId),
    "address:delete": (a, r) => owns(a, r.ownerId),
    "address:use": (a, r) => owns(a, r.ownerId),
  },
};

export default hooks;
