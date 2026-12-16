import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import type { SubscriptionEventData } from "@/lib/payments/provider";
import { processPaymentEvent } from "@/lib/payments/process";
import { product } from "../helpers";

/** A plan product (kind not claimed by any delivery module, so it works in every store). */
export async function planProduct(opts: { interval?: string; priceMinor?: number; active?: boolean; group?: string } = {}) {
  const p = await product({ kind: "membership", priceMinor: opts.priceMinor ?? 1_500, stock: null });
  const plan = await db.plan.create({ data: { productId: p.id, interval: opts.interval ?? "monthly", active: opts.active ?? true, group: opts.group ?? "" } });
  return { product: p, plan };
}

export async function pendingPlanOrder(userId: string, productId: string, provider = "stripe", totalMinor = 1_500) {
  return db.order.create({
    data: {
      number: `ORD-${randomUUID().slice(0, 8)}`, userId, status: "pending_payment", currency: "USD",
      subtotalMinor: totalMinor, taxMinor: 0, shippingMinor: 0, totalMinor,
      idempotencyKey: randomUUID(), paymentProvider: provider, providerSessionId: `cs_${randomUUID()}`, expiresAt: new Date(Date.now() + 60_000),
      lines: { create: [{ productId, nameSnapshot: "Plan", unitPriceMinor: totalMinor, quantity: 1, lineTotalMinor: totalMinor }] },
    },
  });
}

/** The verified "checkout completed" event of a recurring checkout (core path, as from the webhook). */
export async function start(order: { id: string; providerSessionId: string | null; totalMinor: number; paymentProvider: string }, amountMinor = order.totalMinor) {
  const subscriptionId = `sub_${randomUUID()}`;
  const outcome = await processPaymentEvent(order.paymentProvider as "stripe", {
    id: `evt_${randomUUID()}`, type: "payment_succeeded", orderId: order.id, sessionId: order.providerSessionId, amountMinor, currency: "USD",
    started: { subscriptionId, customerId: `cus_${randomUUID().slice(0, 8)}` },
  });
  return { outcome, subscriptionId };
}

export async function activeSubscription(userId: string, opts: { provider?: string; priceMinor?: number } = {}) {
  const { product: p } = await planProduct({ priceMinor: opts.priceMinor });
  const order = await pendingPlanOrder(userId, p.id, opts.provider ?? "stripe", opts.priceMinor ?? 1_500);
  const { outcome, subscriptionId } = await start(order);
  if (outcome !== "applied") throw new Error(`start: ${outcome}`);
  return { order, product: p, sub: await db.subscription.findUniqueOrThrow({ where: { providerSubscriptionId: subscriptionId } }) };
}

export function subEvent(data: Partial<SubscriptionEventData> & { subscriptionId: string; kind: SubscriptionEventData["kind"] }, money: { amountMinor?: number | null; currency?: string | null } = {}, id = `evt_${randomUUID()}`) {
  return processPaymentEvent("stripe", {
    id, type: "subscription", orderId: null, sessionId: null, amountMinor: money.amountMinor ?? null, currency: money.currency ?? null,
    subscription: { invoiceId: null, status: null, cancelAtPeriodEnd: null, periodEnd: null, occurredAt: new Date(), orderId: null, ...data },
  });
}
