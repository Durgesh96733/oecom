import "server-only";
import { db } from "@/lib/db";
import { authorize } from "@/lib/policy";
import type { Actor } from "@/lib/session";
import { gstinState, splitInclusive, splitTax, STATES } from "./gst";
import { sellerGstin } from "./hooks";

/** GST on shipping charges: 18% (composite supply rules vary; documented for the owner). */
export const SHIPPING_GST_BP = 1800;

/**
 * A GST tax invoice for the caller's own order (IN-04), or null. Everything comes from the order's
 * snapshot (rates, HSN, place of supply, invoice number) — never from today's product data.
 */
export async function gstInvoice(actor: Actor, orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { lines: true } });
  if (!order || !authorize(actor, "order:read", { type: "order", ownerId: order.userId })) return null;
  const seller = sellerGstin();
  if (!seller || !order.gstInvoiceNumber) return null;
  const intra = order.placeOfSupply === gstinState(seller);
  const rows = order.lines.map((l) => {
    const rate = l.gstRateBp ?? 1800;
    // The taxable value is what the buyer pays for the line: its share of any discount is deducted first (D17).
    const gross = l.lineTotalMinor - l.discountMinor;
    const { taxable, tax } = splitInclusive(gross, rate);
    return { name: l.nameSnapshot, hsn: l.hsnCode, quantity: l.quantity, rateBp: rate, gross, taxable, ...splitTax(tax, intra) };
  });
  if (order.shippingMinor > 0) {
    const { taxable, tax } = splitInclusive(order.shippingMinor, SHIPPING_GST_BP);
    rows.push({ name: "Shipping", hsn: "9965", quantity: 1, rateBp: SHIPPING_GST_BP, gross: order.shippingMinor, taxable, ...splitTax(tax, intra) });
  }
  const total = (k: "taxable" | "cgst" | "sgst" | "igst" | "gross") => rows.reduce((a, r) => a + r[k], 0);
  return {
    order,
    seller,
    intra,
    placeOfSupplyName: order.placeOfSupply ? `${STATES[order.placeOfSupply]?.[0] ?? ""} (${order.placeOfSupply})` : "—",
    rows,
    totals: { taxable: total("taxable"), cgst: total("cgst"), sgst: total("sgst"), igst: total("igst"), gross: total("gross") },
  };
}
