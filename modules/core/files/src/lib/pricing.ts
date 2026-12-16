import "server-only";
import { HOOKS } from "@/generated/hooks";
import type { Tx } from "./db";
import { db } from "./db";
import { badRequest } from "./http/errors";
import { allocate, lineTotal as rawLineTotal, MoneyError, sum as rawSum } from "./money";

/**
 * Server-side pricing (server-side-pricing). The ONLY place totals are computed. Inputs are the
 * cart id, the database, and server-stored checkout step data; nothing from the request (price,
 * total, currency, discount, shipping) is read. Modules contribute through hooks:
 * resolveLine (e.g. variant prices), cartFacts (e.g. "cart-has-physical") and adjust (shipping, tax).
 */
/** Money overflow (e.g. huge wholesale quantities) is the customer's input: answer 400, never wrap around. */
function guard<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof MoneyError) throw badRequest("This order is too large. Please reduce the quantities.", "amount_too_large");
    throw e;
  }
}
const lineTotal = (u: number, q: number) => guard(() => rawLineTotal(u, q));
const sum = (v: readonly number[]) => guard(() => rawSum(v));

export interface PricedLine {
  productId: string;
  variantId: string | null;
  name: string;
  variantName: string | null;
  unitPriceMinor: number;
  quantity: number;
  lineTotalMinor: number;
  /** D17: this line's share of the cart discount (0 ≤ share ≤ lineTotalMinor). */
  discountMinor: number;
}

export interface PricedCart {
  currency: string;
  lines: PricedLine[];
  facts: string[];
  subtotalMinor: number;
  /** D17: total discount (already split across `lines`); `discountLabel` says which code. */
  discountMinor: number;
  discountLabel: string | null;
  taxMinor: number;
  shippingMinor: number;
  totalMinor: number;
}

export function cartFacts(kinds: readonly { kind: string }[]): Set<string> {
  const facts = new Set<string>();
  for (const h of HOOKS) for (const f of h.cartFacts?.(kinds) ?? []) facts.add(f);
  return facts;
}

export async function priceCart(cartId: string, tx?: Tx, stepData: Readonly<Record<string, unknown>> = {}): Promise<PricedCart> {
  const client = tx ?? db;
  const lines = await client.cartLine.findMany({ where: { cartId }, include: { product: true }, orderBy: { id: "asc" } });
  // The cart's buyer (set by the account step): modules may price for them (e.g. company tiers).
  const buyerId = (await client.cart.findUnique({ where: { id: cartId }, select: { userId: true } }))?.userId ?? null;
  if (lines.length === 0) throw badRequest("Your cart is empty.", "empty_cart");
  const currencies = new Set(lines.map((l) => l.product.currency));
  if (currencies.size !== 1) throw badRequest("All items must use the same currency.", "mixed_currency");
  const currency = [...currencies][0] as string;

  const priced: PricedLine[] = [];
  for (const l of lines) {
    if (!l.product.active) throw badRequest(`"${l.product.name}" is no longer available.`, "inactive_product");
    // A line created for a product option whose option was since removed must not fall back
    // to the product's base price (red-team RT-19).
    if (l.lineKey !== l.productId && l.variantId === null) throw badRequest(`An option of "${l.product.name}" is no longer available.`, "inactive_variant");
    const input = { productId: l.productId, variantId: l.variantId, quantity: l.quantity, buyerId };
    let resolved = null;
    for (const h of HOOKS) {
      resolved = (await h.resolveLine?.(client, input)) ?? null;
      if (resolved) break;
    }
    if (resolved && !resolved.active) throw badRequest(`"${resolved.name}" is no longer available.`, "inactive_variant");
    let current = resolved ?? { unitPriceMinor: l.product.priceMinor, name: l.product.name, variantName: null, active: true };
    for (const h of HOOKS) {
      if (!h.adjustLine) continue;
      const next = await h.adjustLine(client, input, current);
      if (!Number.isSafeInteger(next.unitPriceMinor) || next.unitPriceMinor < 0) throw new Error(`${h.module}: adjustLine returned an invalid price`);
      // An adjustment may only lower the price of an active line (e.g. a wholesale tier).
      current = { ...current, unitPriceMinor: Math.min(current.unitPriceMinor, next.unitPriceMinor) };
    }
    resolved = current;
    const unit = resolved.unitPriceMinor;
    priced.push({
      productId: l.productId,
      variantId: l.variantId,
      name: resolved?.name ?? l.product.name,
      variantName: resolved?.variantName ?? null,
      unitPriceMinor: unit,
      quantity: l.quantity,
      lineTotalMinor: lineTotal(unit, l.quantity),
      discountMinor: 0,
    });
  }
  const subtotalMinor = sum(priced.map((l) => l.lineTotalMinor));
  const facts = cartFacts(lines.map((l) => ({ kind: l.product.kind })));
  if (buyerId) for (const h of HOOKS) for (const f of (await h.buyerFacts?.(client, buyerId)) ?? []) facts.add(f);
  // D17: one discount for the whole cart (first module that answers), capped at the subtotal and
  // split across the lines before tax and shipping are worked out.
  let discountMinor = 0;
  let discountLabel: string | null = null;
  let recurring = false;
  if (HOOKS.some((h) => h.discount)) {
    for (const l of priced) for (const h of HOOKS) if (!recurring && (await h.isRecurringProduct?.(client, l.productId))) recurring = true;
  }
  for (const h of HOOKS) {
    const d = await h.discount?.(client, { cartId, buyerId, currency, subtotalMinor, lines: priced, facts, recurring });
    if (!d) continue;
    if (!Number.isSafeInteger(d.amountMinor) || d.amountMinor < 0) throw new Error(`${h.module}: discount returned an invalid amount`);
    discountMinor = Math.min(d.amountMinor, subtotalMinor);
    discountLabel = d.label;
    break;
  }
  if (discountMinor > 0) {
    const shares = allocate(discountMinor, priced.map((l) => l.lineTotalMinor));
    priced.forEach((l, i) => (l.discountMinor = shares[i] ?? 0));
  }
  const netSubtotal = subtotalMinor - discountMinor;
  let shippingMinor = 0;
  let taxMinor = 0;
  for (const h of HOOKS) {
    const a = await h.adjust?.(client, { cartId, stepData, subtotalMinor: netSubtotal, discountMinor, currency, facts });
    shippingMinor = sum([shippingMinor, a?.shippingMinor ?? 0]);
    taxMinor = sum([taxMinor, a?.taxMinor ?? 0]);
  }
  return { currency, lines: priced, facts: [...facts].sort(), subtotalMinor, discountMinor, discountLabel, taxMinor, shippingMinor, totalMinor: sum([netSubtotal, taxMinor, shippingMinor]) };
}
