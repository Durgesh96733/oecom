import "server-only";
import { HOOKS } from "@/generated/hooks";
import { RetryLaterError } from "../hooks";
import { audit } from "../audit";
import { db, type Tx } from "../db";
import { log } from "../log";
import { IllegalTransitionError, transitionOrder } from "../orders";
import type { VerifiedPaymentEvent } from "./provider";

/**
 * Applies a VERIFIED payment event exactly once (webhook-idempotency, webhook-amount-match).
 * - the provider event id is unique: a replay or duplicate delivery is a no-op
 * - the event must match the stored order: provider, session id, amount and currency
 * - the state change goes through the order state machine (compare-and-set)
 * Returns an outcome for logging; callers answer 200 for everything except internal errors, so the
 * provider stops retrying events that can never succeed.
 */
export type PaymentOutcome = "applied" | "duplicate" | "ignored" | "rejected";

export async function releaseStock(tx: Tx, orderId: string): Promise<void> {
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { userId: true } });
  const lines = await tx.orderLine.findMany({ where: { orderId }, include: { product: true } });
  for (const l of lines) {
    const input = { productId: l.productId, variantId: l.variantId, quantity: l.quantity, buyerId: order?.userId ?? null };
    let handled = false;
    for (const h of HOOKS) if (!handled) handled = (await h.releaseStock?.(tx, input)) ?? false;
    if (!handled && l.product.stock !== null) await tx.product.update({ where: { id: l.productId }, data: { stock: { increment: l.quantity } } });
  }
  for (const h of HOOKS) await h.onOrderReleased?.(tx, { orderId });
}

export async function processPaymentEvent(provider: string, ev: VerifiedPaymentEvent): Promise<PaymentOutcome> {
  try {
    return await db.$transaction(async (tx) => {
      if (await tx.paymentEvent.findUnique({ where: { providerEventId: ev.id } })) return "duplicate";
      const order = ev.orderId ? await tx.order.findUnique({ where: { id: ev.orderId } }) : null;
      const record = (outcome: string) =>
        tx.paymentEvent.create({ data: { provider, providerEventId: ev.id, type: ev.type, orderId: order?.id ?? null, outcome } });

      if (ev.type === "ignored") {
        await record("ignored");
        return "ignored";
      }
      if (ev.type === "subscription") {
        let outcome: "applied" | "rejected" | "ignored" = "ignored";
        for (const h of HOOKS) {
          const r = (await h.onSubscriptionEvent?.(tx, ev)) ?? null;
          if (r) {
            outcome = r;
            break;
          }
        }
        await record(outcome);
        return outcome;
      }
      if (!order) {
        await record("rejected:unknown_order");
        await audit({ actor: null, action: "payment.rejected", target: `event:${ev.id}`, detail: { reason: "unknown order" } }, tx);
        return "rejected";
      }
      // A module may expect a different FIRST payment for its order (only: a configured free trial = 0).
      let expected = order.totalMinor;
      if (ev.type === "payment_succeeded") {
        for (const h of HOOKS) {
          const v = (await h.expectedFirstPaymentMinor?.(tx, order.id)) ?? null;
          if (v !== null) {
            expected = v;
            break;
          }
        }
      }
      const mismatch =
        order.paymentProvider !== provider ||
        order.providerSessionId !== ev.sessionId ||
        ev.amountMinor !== expected ||
        ev.currency !== order.currency;
      if (mismatch) {
        await record("rejected:mismatch");
        await audit({
          actor: null,
          action: "payment.rejected",
          target: `order:${order.id}`,
          detail: { reason: "amount/currency/session mismatch", expected: { total: order.totalMinor, currency: order.currency }, got: { total: ev.amountMinor, currency: ev.currency } },
        }, tx);
        return "rejected";
      }
      try {
        if (ev.type === "payment_succeeded") {
          await transitionOrder(tx, order, "paid", null, `payment ${ev.id}`);
          // Same transaction: if a module fails (e.g. grant creation), the payment is not marked applied
          // and the provider retries the webhook.
          for (const h of HOOKS) await h.onOrderPaid?.(tx, { orderId: order.id, started: ev.started ?? null });
          if (order.userId) await tx.cartLine.deleteMany({ where: { cart: { userId: order.userId } } });
        } else {
          await transitionOrder(tx, order, "cancelled", null, `payment failed ${ev.id}`);
          await releaseStock(tx, order.id);
        }
      } catch (e) {
        if (!(e instanceof IllegalTransitionError)) throw e;
        await record("rejected:state");
        // Money arrived for an order that is no longer payable (e.g. cancelled): someone must refund it.
        if (ev.type === "payment_succeeded") {
          log.error("payment received for an order that is not payable; refund needed", { orderId: order.id, eventId: ev.id, status: order.status });
          await audit({ actor: null, action: "payment.refund_needed", target: `order:${order.id}`, detail: { status: order.status, amountMinor: ev.amountMinor, currency: ev.currency, provider } }, tx);
        }
        return "rejected";
      }
      await record("applied");
      return "applied";
    });
  } catch (e) {
    // Two deliveries racing past the duplicate check: the unique index makes one fail. It is a duplicate.
    if (typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "P2002") return "duplicate";
    if (e instanceof RetryLaterError) log.info("payment event deferred; the provider will retry", { eventId: ev.id, reason: e.message });
    else log.error("payment event processing failed", { eventId: ev.id, err: e });
    throw e;
  }
}
