import "server-only";
import { audit } from "@/lib/audit";
import type { Tx } from "@/lib/db";
import { RetryLaterError, type StoreHooks } from "@/lib/hooks";
import { badRequest } from "@/lib/http/errors";
import { orderNumber, transitionOrder } from "@/lib/orders";
import { paymentProvider } from "@/lib/payments/provider";
import { INTERVALS, isInterval, planForOrder, planForProduct, TRIAL_DAYS } from "./plans";

const owns = (actor: { kind: string; id?: string }, ownerId: string | null) => actor.kind === "user" && ownerId !== null && actor.id === ownerId;

/**
 * subscriptions hooks (D15):
 * - a plan product is checked out alone, quantity 1 (checked when added and in the order transaction)
 * - the recurring checkout is built from the plan row, the server-priced order and the owner's trial
 * - the subscription is recorded inside the payment transaction, from the provider's verified event
 * - renewals must match a local subscription, its amount and currency; each creates one paid order
 *   (keyed by invoice id) that other modules fulfil like any order
 * - provider state changes are applied in event-time order
 */
async function renewal(tx: Tx, sub: { id: string; firstOrderId: string; userId: string; amountMinor: number; currency: string; provider: string }, invoiceId: string) {
  const idempotencyKey = `renewal:${invoiceId}`;
  if (await tx.order.findUnique({ where: { idempotencyKey } })) return;
  const first = await tx.order.findUniqueOrThrow({ where: { id: sub.firstOrderId }, include: { lines: true } });
  const created = await tx.order.create({
    data: {
      number: orderNumber(),
      userId: sub.userId,
      status: "pending_payment",
      currency: first.currency,
      subtotalMinor: first.subtotalMinor,
      taxMinor: first.taxMinor,
      shippingMinor: first.shippingMinor,
      totalMinor: first.totalMinor,
      idempotencyKey,
      paymentProvider: sub.provider,
      expiresAt: new Date(),
      subscriptionId: sub.id,
      lines: { create: first.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, variantName: l.variantName, nameSnapshot: l.nameSnapshot, unitPriceMinor: l.unitPriceMinor, quantity: l.quantity, lineTotalMinor: l.lineTotalMinor })) },
    },
  });
  // Lazy import: the generated hook list imports this file.
  const { HOOKS } = await import("@/generated/hooks");
  for (const h of HOOKS) await h.onOrderCopied?.(tx, { fromOrderId: first.id, toOrderId: created.id });
  await transitionOrder(tx, created, "paid", null, `subscription renewal ${invoiceId}`);
  for (const h of HOOKS) await h.onOrderPaid?.(tx, { orderId: created.id, renewalOf: first.id });
}

const hooks: StoreHooks = {
  module: "subscriptions",

  async validateLine(tx, line) {
    const plan = await planForProduct(tx, line.productId);
    if (!plan) return;
    if (!plan.active) throw badRequest("This plan is not available.", "plan_inactive");
    if (line.quantity !== 1) throw badRequest("A subscription is bought one at a time.", "plan_quantity");
  },

  async onOrderCreated(tx, ctx) {
    const lines = await tx.orderLine.findMany({ where: { orderId: ctx.orderId }, select: { productId: true, quantity: true } });
    const plans = [];
    for (const l of lines) {
      const plan = await planForProduct(tx, l.productId);
      if (plan) plans.push({ plan, quantity: l.quantity });
    }
    if (plans.length === 0) return;
    if (lines.length !== 1 || plans[0]?.quantity !== 1) throw badRequest("A subscription must be checked out on its own, one at a time. Please remove other items.", "plan_alone");
    if (!plans[0].plan.active || !isInterval(plans[0].plan.interval)) throw badRequest("This plan is not available.", "plan_inactive");
  },

  async isRecurringProduct(tx, productId) {
    return (await planForProduct(tx, productId)) !== null;
  },

  async checkoutRecurring(tx, orderId) {
    const plan = await planForOrder(tx, orderId);
    if (!plan || !isInterval(plan.interval)) return null;
    const i = INTERVALS[plan.interval];
    return { interval: i.interval, intervalCount: i.intervalCount, trialDays: TRIAL_DAYS };
  },

  async expectedFirstPaymentMinor(tx, orderId) {
    if (TRIAL_DAYS === 0) return null;
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { paymentProvider: true } });
    // The development test provider simulates a paid first period instead of a trial.
    if (!order || order.paymentProvider === "test") return null;
    return (await planForOrder(tx, orderId)) ? 0 : null;
  },

  async onOrderPaid(tx, ctx) {
    if (ctx.renewalOf) return;
    const plan = await planForOrder(tx, ctx.orderId);
    if (!plan) return;
    const order = await tx.order.findUniqueOrThrow({ where: { id: ctx.orderId } });
    if (!order.userId) return;
    // The provider must tell us which subscription it started; the test provider has none.
    const started = ctx.started ?? (order.paymentProvider === "test" ? { subscriptionId: `test_sub_${order.id}`, customerId: null } : null);
    if (!started) {
      // Paid as a one-time purchase (e.g. the product became a plan while the order was open):
      // keep the payment, start no subscription, and leave a trace for the owner. Never block a paid order.
      await audit({ actor: null, action: "module.subscriptions.not_started", target: `order:${order.id}`, detail: { reason: "paid without a provider subscription" } }, tx);
      return;
    }
    if (await tx.subscription.findUnique({ where: { firstOrderId: order.id } })) return;
    const days = isInterval(plan.interval) ? INTERVALS[plan.interval].days : 31;
    const sub = await tx.subscription.create({
      data: {
        userId: order.userId,
        planId: plan.id,
        firstOrderId: order.id,
        provider: order.paymentProvider,
        providerSubscriptionId: started.subscriptionId,
        providerCustomerId: started.customerId,
        status: TRIAL_DAYS > 0 ? "trialing" : "active",
        currentPeriodEnd: new Date(Date.now() + (TRIAL_DAYS > 0 ? TRIAL_DAYS : days) * 86_400_000),
        amountMinor: order.totalMinor,
        currency: order.currency,
        // Provider events older than the checkout (e.g. "incomplete" before payment) must not apply (RT-25).
        lastEventAt: started.occurredAt ?? new Date(),
      },
    });
    await tx.order.update({ where: { id: order.id }, data: { subscriptionId: sub.id } });
  },

  async onSubscriptionEvent(tx, ev) {
    const data = ev.subscription;
    if (!data) return null;
    const sub = await tx.subscription.findUnique({ where: { providerSubscriptionId: data.subscriptionId } });
    if (!sub) {
      // Not (yet) ours. Retry only if it names one of our orders that is still waiting for payment.
      if (data.orderId) {
        const order = await tx.order.findUnique({ where: { id: data.orderId }, select: { status: true } });
        if (order?.status === "pending_payment") throw new RetryLaterError("subscription event before its checkout completed");
      }
      return "ignored";
    }
    if (data.kind === "renewal_paid") {
      if (!data.invoiceId || ev.amountMinor !== sub.amountMinor || ev.currency !== sub.currency) {
        await audit({ actor: null, action: "payment.rejected", target: `subscription:${sub.id}`, detail: { reason: "renewal amount/currency mismatch", expected: { total: sub.amountMinor, currency: sub.currency }, got: { total: ev.amountMinor, currency: ev.currency } } }, tx);
        return "rejected";
      }
      await renewal(tx, sub, data.invoiceId);
      const later = data.periodEnd && (!sub.currentPeriodEnd || data.periodEnd > sub.currentPeriodEnd);
      await tx.subscription.update({ where: { id: sub.id }, data: { ...(later ? { currentPeriodEnd: data.periodEnd } : {}), ...(sub.status === "past_due" || sub.status === "trialing" ? { status: "active" } : {}) } });
      return "applied";
    }
    // State change: apply only if newer than the last applied one (deliveries can arrive out of order),
    // and never move a started subscription back to "incomplete" (RT-25).
    if (data.occurredAt <= sub.lastEventAt) return "ignored";
    const status = data.status === "incomplete" && sub.status !== "incomplete" ? null : data.status;
    await tx.subscription.update({
      where: { id: sub.id },
      data: {
        lastEventAt: data.occurredAt,
        ...(status ? { status } : {}),
        ...(data.cancelAtPeriodEnd !== null ? { cancelAtPeriodEnd: data.cancelAtPeriodEnd } : {}),
        ...(data.periodEnd ? { currentPeriodEnd: data.periodEnd } : {}),
      },
    });
    return "applied";
  },

  async exportData(tx, userId) {
    const subs = await tx.subscription.findMany({ where: { userId }, select: { status: true, cancelAtPeriodEnd: true, currentPeriodEnd: true, amountMinor: true, currency: true, createdAt: true, plan: { select: { interval: true, product: { select: { name: true } } } } } });
    return { subscriptions: subs.map(({ plan, ...s }) => ({ ...s, plan: plan.product.name, interval: plan.interval })) };
  },

  async onAccountDeleted(tx, userId) {
    // Stop the charges first. If the provider cannot be reached, deletion fails and nothing is deleted.
    const live = await tx.subscription.findMany({ where: { userId, status: { not: "canceled" } } });
    const provider = live.length ? paymentProvider() : null;
    for (const s of live) {
      if (provider && s.provider === provider.name) await provider.cancelNow(s.providerSubscriptionId);
      else if (s.provider !== "test") throw new Error("cannot cancel a subscription with another payment provider");
    }
    await tx.subscription.deleteMany({ where: { userId } });
  },

  policies: {
    "subscription:read": (a, r) => owns(a, r.ownerId),
    "subscription:cancel": (a, r) => owns(a, r.ownerId),
    "subscription:resume": (a, r) => owns(a, r.ownerId),
    "subscription:update-payment": (a, r) => owns(a, r.ownerId),
  },
};

export default hooks;
