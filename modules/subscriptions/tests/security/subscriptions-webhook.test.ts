import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { stripeProvider } from "@/lib/payments/provider";
import { createUser } from "../helpers";
import { activeSubscription, pendingPlanOrder, planProduct, start, subEvent } from "./subscriptions-fixtures";

const SECRET = "whsec_test_0123456789abcdefABCDEF";
const provider = stripeProvider("sk_test_0123456789abcdefghij", SECRET);
const stripe = new Stripe("sk_test_0123456789abcdefghij");
const signed = (payload: string) => new Headers({ "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET }) });
const now = () => Math.floor(Date.now() / 1000);

describe("D15 provider event mapping (Stripe, signed payloads)", () => {
  it("a completed subscription checkout reports the subscription it started; a trial start counts as paid", () => {
    for (const [status, amount] of [["paid", 1500], ["no_payment_required", 0]] as const) {
      const body = JSON.stringify({ id: `evt_${status}`, object: "event", created: now(), type: "checkout.session.completed", data: { object: { id: "cs_1", object: "checkout.session", mode: "subscription", payment_status: status, amount_total: amount, currency: "usd", subscription: "sub_123", customer: "cus_9", metadata: { orderId: "o1" } } } });
      const ev = provider.verifyWebhook(body, signed(body));
      expect(ev).toMatchObject({ type: "payment_succeeded", orderId: "o1", amountMinor: amount, started: { subscriptionId: "sub_123", customerId: "cus_9" } });
    }
  });

  it("a one-time checkout with nothing to pay is NOT a success", () => {
    const body = JSON.stringify({ id: "evt_np", object: "event", created: now(), type: "checkout.session.completed", data: { object: { id: "cs_2", object: "checkout.session", mode: "payment", payment_status: "no_payment_required", amount_total: 0, currency: "usd", metadata: { orderId: "o1" } } } });
    expect(provider.verifyWebhook(body, signed(body)).type).toBe("ignored");
  });

  it("only renewal invoices (subscription_cycle) become renewal events", () => {
    const invoice = (reason: string) => JSON.stringify({ id: `evt_inv_${reason}`, object: "event", created: now(), type: "invoice.paid", data: { object: { id: "in_1", object: "invoice", billing_reason: reason, amount_paid: 1500, currency: "usd", parent: { type: "subscription_details", subscription_details: { subscription: "sub_123", metadata: { orderId: "o1" } } }, lines: { data: [{ period: { start: now(), end: now() + 2_600_000 } }] } } } });
    const renewal = provider.verifyWebhook(invoice("subscription_cycle"), signed(invoice("subscription_cycle")));
    expect(renewal).toMatchObject({ type: "subscription", amountMinor: 1500, currency: "USD", subscription: { kind: "renewal_paid", subscriptionId: "sub_123", invoiceId: "in_1", orderId: "o1" } });
    expect(provider.verifyWebhook(invoice("subscription_create"), signed(invoice("subscription_create"))).type).toBe("ignored");
    expect(provider.verifyWebhook(invoice("manual"), signed(invoice("manual"))).type).toBe("ignored");
  });

  it("subscription updates and deletions map to a known status; a tampered body is refused", () => {
    const body = JSON.stringify({ id: "evt_su", object: "event", created: now(), type: "customer.subscription.deleted", data: { object: { id: "sub_123", object: "subscription", status: "active", cancel_at_period_end: false, metadata: {}, items: { data: [{ current_period_end: now() }] } } } });
    expect(provider.verifyWebhook(body, signed(body)).subscription).toMatchObject({ kind: "subscription_updated", status: "canceled" });
    expect(() => provider.verifyWebhook(body.replace("sub_123", "sub_999"), signed(body))).toThrow();
  });
});

describe("SUB-02 renewals must match a subscription of this store", () => {
  it("a paid renewal creates exactly one paid order with the original lines, linked to the subscription", async () => {
    const u = await createUser();
    const { sub, order } = await activeSubscription(u.id);
    const end = new Date(Date.now() + 40 * 86_400_000);
    expect(await subEvent({ kind: "renewal_paid", subscriptionId: sub.providerSubscriptionId, invoiceId: "in_A", periodEnd: end }, { amountMinor: 1500, currency: "USD" })).toBe("applied");
    const renewals = await db.order.findMany({ where: { subscriptionId: sub.id, id: { not: order.id } }, include: { lines: true } });
    expect(renewals).toHaveLength(1);
    expect(renewals[0]).toMatchObject({ status: "paid", userId: u.id, totalMinor: 1500 });
    expect(renewals[0]?.lines[0]?.productId).toBe((await db.orderLine.findFirstOrThrow({ where: { orderId: order.id } })).productId);
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).currentPeriodEnd?.getTime()).toBe(end.getTime());
  });

  it("a renewal for an unknown or foreign subscription is ignored and creates nothing", async () => {
    const before = await db.order.count();
    expect(await subEvent({ kind: "renewal_paid", subscriptionId: "sub_not_ours", invoiceId: "in_X" }, { amountMinor: 1500, currency: "USD" })).toBe("ignored");
    expect(await db.order.count()).toBe(before);
  });

  it.each([
    ["lower amount", { amountMinor: 1, currency: "USD" }],
    ["other currency", { amountMinor: 1500, currency: "EUR" }],
  ])("a renewal with a %s is rejected, audited, and creates no order", async (_n, money) => {
    const u = await createUser();
    const { sub } = await activeSubscription(u.id);
    expect(await subEvent({ kind: "renewal_paid", subscriptionId: sub.providerSubscriptionId, invoiceId: `in_${randomUUID()}` }, money)).toBe("rejected");
    expect(await db.order.count({ where: { subscriptionId: sub.id, status: "paid", idempotencyKey: { startsWith: "renewal:" } } })).toBe(0);
    expect(await db.auditLog.count({ where: { target: `subscription:${sub.id}`, action: "payment.rejected" } })).toBe(1);
  });

  it("the first payment must equal the order total (no trial configured): a 0 'trial' is rejected", async () => {
    const u = await createUser();
    const { product: p } = await planProduct();
    const order = await pendingPlanOrder(u.id, p.id);
    expect((await start(order, 0)).outcome).toBe("rejected");
    expect(await db.subscription.count({ where: { firstOrderId: order.id } })).toBe(0);
  });
});

describe("SUB-03 replays, duplicates and ordering", () => {
  it("the same event twice, or the same invoice in two events, creates one renewal order", async () => {
    const u = await createUser();
    const { sub } = await activeSubscription(u.id);
    const ev = { kind: "renewal_paid" as const, subscriptionId: sub.providerSubscriptionId, invoiceId: "in_dup" };
    expect(await subEvent(ev, { amountMinor: 1500, currency: "USD" }, "evt_same")).toBe("applied");
    expect(await subEvent(ev, { amountMinor: 1500, currency: "USD" }, "evt_same")).toBe("duplicate");
    expect(await subEvent(ev, { amountMinor: 1500, currency: "USD" }, "evt_other")).toBe("applied");
    const results = await Promise.all([1, 2, 3].map((i) => subEvent({ ...ev, invoiceId: "in_race" }, { amountMinor: 1500, currency: "USD" }, `evt_race_${i}_${sub.id}`).catch(() => "error")));
    expect(results.filter((r) => r === "applied").length).toBeGreaterThanOrEqual(1);
    expect(await db.order.count({ where: { idempotencyKey: { in: ["renewal:in_dup", "renewal:in_race"] } } })).toBe(2);
  });

  it("an older state event cannot roll back a newer one", async () => {
    const u = await createUser();
    const { sub } = await activeSubscription(u.id);
    const t = Date.now();
    expect(await subEvent({ kind: "subscription_updated", subscriptionId: sub.providerSubscriptionId, status: "canceled", occurredAt: new Date(t) })).toBe("applied");
    expect(await subEvent({ kind: "subscription_updated", subscriptionId: sub.providerSubscriptionId, status: "active", occurredAt: new Date(t - 60_000) })).toBe("ignored");
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe("canceled");
  });

  it("a status event older than the checkout cannot knock a new subscription back to 'incomplete' (RT-25)", async () => {
    const u = await createUser();
    const { sub } = await activeSubscription(u.id);
    // Stripe sends subscription.created (status incomplete) before the checkout completes; delivered late:
    const r = await subEvent({ kind: "subscription_updated", subscriptionId: sub.providerSubscriptionId, status: "incomplete", occurredAt: new Date(Date.now() - 5_000) });
    expect(r).toBe("ignored");
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe("active");
    // Even a newer event never moves a started subscription back to incomplete.
    await subEvent({ kind: "subscription_updated", subscriptionId: sub.providerSubscriptionId, status: "incomplete", occurredAt: new Date(Date.now() + 5_000) });
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe("active");
  });

  it("a state event that arrives before its checkout is retried later (nothing recorded); foreign ones are not", async () => {
    const u = await createUser();
    const { product: p } = await planProduct();
    const order = await pendingPlanOrder(u.id, p.id);
    await expect(subEvent({ kind: "subscription_updated", subscriptionId: "sub_early", status: "active", orderId: order.id }, {}, "evt_early")).rejects.toThrow(/before its checkout/);
    expect(await db.paymentEvent.count({ where: { providerEventId: "evt_early" } })).toBe(0);
    expect(await subEvent({ kind: "subscription_updated", subscriptionId: "sub_foreign", status: "active", orderId: null })).toBe("ignored");
    expect(await subEvent({ kind: "subscription_updated", subscriptionId: "sub_foreign2", status: "active", orderId: "not-an-order" })).toBe("ignored");
  });

  it("a plan order paid without a provider subscription keeps its payment, starts nothing, and is audited (RT-26)", async () => {
    const u = await createUser();
    const { product: p } = await planProduct();
    const order = await pendingPlanOrder(u.id, p.id);
    const { processPaymentEvent } = await import("@/lib/payments/process");
    expect(await processPaymentEvent("stripe", { id: `evt_${order.id}`, type: "payment_succeeded", orderId: order.id, sessionId: order.providerSessionId, amountMinor: 1500, currency: "USD" })).toBe("applied");
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("paid");
    expect(await db.subscription.count({ where: { firstOrderId: order.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "module.subscriptions.not_started", target: `order:${order.id}` } })).toBe(1);
  });

  it("a replayed checkout-completed event does not create a second subscription", async () => {
    const u = await createUser();
    const { order } = await activeSubscription(u.id);
    expect((await start({ ...order })).outcome).not.toBe("applied");
    expect(await db.subscription.count({ where: { firstOrderId: order.id } })).toBe(1);
  });
});
