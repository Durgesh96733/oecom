import "server-only";
import { SETTINGS } from "@/generated/settings";
import { env } from "@/lib/env";
import type { StoreHooks } from "@/lib/hooks";
import { STORE_CURRENCY } from "@/lib/store";
import { financialYear, gstinState, isValidGstin, stateFromRegion } from "./gst";
import { razorpayProvider } from "./razorpay";

/** Cash on delivery limits (IN-02). */
export const COD_MAX_MINOR = 5_000_000; // ₹50,000
export const COD_MAX_OPEN = 3;
const COD_KINDS = new Set(["physical", "perishable"]);
export const COD_ENABLED = SETTINGS["codEnabled"] !== false;
export const GST_REGISTERED = SETTINGS["gstRegistered"] !== false;

/** The seller's GSTIN, if configured (and the business is GST-registered). */
export function sellerGstin(): string | null {
  const g = env()["STORE_GSTIN"];
  return GST_REGISTERED && typeof g === "string" && isValidGstin(g) ? g : null;
}

function placeOfSupply(stepData: Readonly<Record<string, unknown>>): { state: string | null; buyerGstin: string | null } {
  const gst = stepData["gst-details"] as { gstin?: unknown } | undefined;
  if (typeof gst?.gstin === "string" && isValidGstin(gst.gstin)) return { state: gstinState(gst.gstin), buyerGstin: gst.gstin };
  const addr = stepData["shipping-address"] as { snapshot?: { region?: unknown; country?: unknown } } | undefined;
  const region = typeof addr?.snapshot?.region === "string" ? addr.snapshot.region : null;
  return { state: stateFromRegion(region), buyerGstin: null };
}

/**
 * region-in hooks: Razorpay as a payment provider, cash on delivery as a pay-later method (D16),
 * GST snapshots on orders and sequential invoice numbers when an order is paid.
 */
const hooks: StoreHooks = {
  module: "region-in",

  paymentProvider: {
    name: "razorpay",
    create() {
      const e = env();
      return razorpayProvider(String(e["RAZORPAY_KEY_ID"]), String(e["RAZORPAY_KEY_SECRET"]), String(e["RAZORPAY_WEBHOOK_SECRET"]));
    },
  },

  offlinePayment: {
    method: "cod",
    label: "Cash on delivery",
    description: "Pay in cash when the parcel arrives.",
    async eligible(tx, { actor, priced, cartKinds }) {
      if (!COD_ENABLED) return "Cash on delivery is not offered.";
      if (priced.currency !== "INR" || STORE_CURRENCY !== "INR") return "Cash on delivery is only available in INR.";
      if (cartKinds.length === 0 || cartKinds.some((k) => !COD_KINDS.has(k))) return "Cash on delivery is only available for physical goods.";
      if (!actor.emailVerified) return "Please verify your e-mail address first.";
      if (priced.totalMinor > COD_MAX_MINOR) return "This order is above the cash on delivery limit (₹50,000).";
      // Lock the customer's row so parallel requests cannot all pass the open-order count.
      await tx.user.update({ where: { id: actor.id }, data: { updatedAt: new Date() }, select: { id: true } });
      const open = await tx.order.count({ where: { userId: actor.id, paymentProvider: "cod", status: { in: ["confirmed_unpaid", "shipped_unpaid"] } } });
      if (open >= COD_MAX_OPEN) return `You already have ${COD_MAX_OPEN} unpaid cash on delivery orders.`;
      return null;
    },
  },

  async onOrderCreated(tx, ctx) {
    // Snapshot the GST rate and HSN code per line, and the place of supply, as they are now.
    const lines = await tx.orderLine.findMany({ where: { orderId: ctx.orderId }, select: { id: true, product: { select: { gstRateBp: true, hsnCode: true } } } });
    for (const l of lines) await tx.orderLine.update({ where: { id: l.id }, data: { gstRateBp: l.product.gstRateBp, hsnCode: l.product.hsnCode } });
    const seller = sellerGstin();
    const pos = placeOfSupply(ctx.stepData);
    await tx.order.update({ where: { id: ctx.orderId }, data: { placeOfSupply: pos.state ?? (seller ? gstinState(seller) : null), buyerGstin: pos.buyerGstin } });
  },

  async onOrderPaid(tx, { orderId }) {
    // Sequential invoice numbers per financial year, assigned atomically in the payment transaction.
    if (!sellerGstin()) return;
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { gstInvoiceNumber: true } });
    if (!order || order.gstInvoiceNumber) return;
    const issued = new Date();
    const fy = financialYear(issued);
    const counter = await tx.gstInvoiceCounter.upsert({ where: { financialYear: fy }, create: { financialYear: fy, next: 2 }, update: { next: { increment: 1 } } });
    const n = counter.next - 1;
    await tx.order.update({ where: { id: orderId }, data: { gstInvoiceNumber: `INV/${fy}/${String(n).padStart(6, "0")}`, gstInvoiceDate: issued } });
  },

  async exportData(tx, userId) {
    const orders = await tx.order.findMany({ where: { userId, gstInvoiceNumber: { not: null } }, select: { number: true, gstInvoiceNumber: true, gstInvoiceDate: true, buyerGstin: true, placeOfSupply: true } });
    return { gstInvoices: orders };
  },
};

export default hooks;
