import "server-only";
import Stripe from "stripe";
import { HOOKS } from "@/generated/hooks";
import { env } from "../env";

/**
 * Payment providers (pluggable; Stripe by default, Razorpay arrives with region-in).
 * The store never renders card fields: customers pay on the provider's hosted page, which keeps
 * the store in PCI SAQ-A scope (pci-saq-a-hosted-payment). Amounts sent to the provider come
 * only from the stored order.
 */
export interface CheckoutRequest {
  orderId: string;
  number: string;
  currency: string;
  totalMinor: number;
  lines: { name: string; unitPriceMinor: number; quantity: number }[];
  successUrl: string;
  cancelUrl: string;
  /** The provider session already stored on the order, when its payment page is re-opened. */
  existingSessionId?: string | null;
  /** Set by a module (subscriptions, D15) to bill the same lines every interval. From the database only. */
  recurring?: { interval: "month" | "year"; intervalCount: number; trialDays: number } | null;
}

/** Subscription data carried by provider events (D15). Ids are the provider's. */
export interface SubscriptionEventData {
  kind: "renewal_paid" | "subscription_updated";
  subscriptionId: string;
  /** renewal_paid: the invoice being paid (renewal orders are keyed by it). */
  invoiceId: string | null;
  /** subscription_updated: provider status, mapped to active|trialing|past_due|canceled|incomplete. */
  status: "active" | "trialing" | "past_due" | "canceled" | "incomplete" | null;
  cancelAtPeriodEnd: boolean | null;
  periodEnd: Date | null;
  /** When the provider created the event: used to ignore out-of-order deliveries. */
  occurredAt: Date;
  /** The store order the subscription was created from (metadata we set at checkout). */
  orderId: string | null;
}

export interface VerifiedPaymentEvent {
  id: string;
  type: "payment_succeeded" | "payment_failed" | "subscription" | "ignored";
  orderId: string | null;
  sessionId: string | null;
  amountMinor: number | null;
  currency: string | null;
  /** payment_succeeded of a recurring checkout: the subscription it started. */
  started?: { subscriptionId: string; customerId: string | null; occurredAt?: Date } | null;
  /** type "subscription": renewal or state change. */
  subscription?: SubscriptionEventData | null;
}

export interface PaymentProvider {
  /** "stripe", "test", or a module provider such as "razorpay" (D16). */
  name: string;
  createCheckout(req: CheckoutRequest): Promise<{ url: string; sessionId: string }>;
  /** Throws if the signature, timestamp or payload is not valid. */
  verifyWebhook(rawBody: string, headers: Headers): VerifiedPaymentEvent;
  /**
   * Closes an unpaid hosted checkout so it can no longer be paid (used when the customer switches
   * to a pay-later method). Resolves if it is closed or already expired; THROWS if it was paid or
   * its state cannot be confirmed — the caller must then not cancel the order.
   */
  closeCheckout(sessionId: string): Promise<void>;
  /** Recurring billing (D15). Cancel or resume at the end of the current period. */
  setCancelAtPeriodEnd(subscriptionId: string, cancel: boolean): Promise<void>;
  /** Stop billing now (account deletion). Must not throw if it is already cancelled. */
  cancelNow(subscriptionId: string): Promise<void>;
  /** A short-lived hosted page where the customer updates their card, or null if unsupported. */
  cardUpdateUrl(customerId: string, subscriptionId: string, returnUrl: string): Promise<string | null>;
}

const SUB_STATUS: Record<string, SubscriptionEventData["status"]> = {
  active: "active",
  trialing: "trialing",
  past_due: "past_due",
  unpaid: "past_due",
  canceled: "canceled",
  incomplete_expired: "canceled",
  incomplete: "incomplete",
  paused: "past_due",
};
const id = (v: unknown): string | null => (typeof v === "string" ? v : v && typeof v === "object" && "id" in v && typeof v.id === "string" ? v.id : null);

export const WEBHOOK_TOLERANCE_SECONDS = 300;

export function stripeProvider(secretKey: string, webhookSecret: string): PaymentProvider {
  const stripe = new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 20_000, telemetry: false });
  return {
    name: "stripe",
    async closeCheckout(sessionId) {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.status === "expired") return;
      if (session.status !== "open") throw new Error(`checkout session is ${session.status}`);
      await stripe.checkout.sessions.expire(sessionId);
    },
    async createCheckout(req) {
      const r = req.recurring ?? null;
      const session = await stripe.checkout.sessions.create(
        {
          mode: r ? "subscription" : "payment",
          client_reference_id: req.orderId,
          metadata: { orderId: req.orderId },
          ...(r
            ? { subscription_data: { metadata: { orderId: req.orderId }, ...(r.trialDays > 0 ? { trial_period_days: r.trialDays } : {}) } }
            : { payment_intent_data: { metadata: { orderId: req.orderId } } }),
          line_items: req.lines.map((l) => ({
            quantity: l.quantity,
            price_data: {
              currency: req.currency.toLowerCase(),
              unit_amount: l.unitPriceMinor,
              product_data: { name: l.name.slice(0, 250) },
              ...(r ? { recurring: { interval: r.interval, interval_count: r.intervalCount } } : {}),
            },
          })),
          success_url: req.successUrl,
          cancel_url: req.cancelUrl,
          expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        },
        { idempotencyKey: `order-${req.orderId}` },
      );
      if (!session.url) throw new Error("payment provider returned no checkout URL");
      return { url: session.url, sessionId: session.id };
    },
    verifyWebhook(rawBody, headers) {
      const signature = headers.get("stripe-signature");
      if (!signature) throw new Error("missing signature");
      const event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret, WEBHOOK_TOLERANCE_SECONDS);
      const base = { id: event.id, orderId: null, sessionId: null, amountMinor: null, currency: null };
      switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
        case "checkout.session.async_payment_failed":
        case "checkout.session.expired": {
          const s = event.data.object;
          // A subscription with a free trial completes with nothing to pay; core still checks the
          // amount against what the order's module expects (0 only for a configured trial).
          const trialStart = s.mode === "subscription" && s.payment_status === "no_payment_required";
          const succeeded =
            (event.type === "checkout.session.completed" && (s.payment_status === "paid" || trialStart)) || event.type === "checkout.session.async_payment_succeeded";
          const failed = event.type === "checkout.session.async_payment_failed" || event.type === "checkout.session.expired";
          const subscriptionId = s.mode === "subscription" ? id(s.subscription) : null;
          return {
            id: event.id,
            type: succeeded ? "payment_succeeded" : failed ? "payment_failed" : "ignored",
            orderId: typeof s.metadata?.["orderId"] === "string" ? s.metadata["orderId"] : null,
            sessionId: s.id,
            amountMinor: s.amount_total ?? null,
            currency: s.currency ? s.currency.toUpperCase() : null,
            started: subscriptionId ? { subscriptionId, customerId: id(s.customer), occurredAt: new Date(event.created * 1000) } : null,
          };
        }
        case "invoice.paid": {
          const inv = event.data.object;
          const details = inv.parent?.type === "subscription_details" ? inv.parent.subscription_details : null;
          const subscriptionId = id(details?.subscription);
          // Only renewals: the first invoice is covered by checkout.session.completed.
          if (!subscriptionId || inv.billing_reason !== "subscription_cycle" || !inv.id) return { ...base, type: "ignored" };
          return {
            ...base,
            type: "subscription",
            amountMinor: inv.amount_paid,
            currency: inv.currency.toUpperCase(),
            subscription: {
              kind: "renewal_paid",
              subscriptionId,
              invoiceId: inv.id,
              status: null,
              cancelAtPeriodEnd: null,
              periodEnd: inv.lines.data[0]?.period?.end ? new Date(inv.lines.data[0].period.end * 1000) : null,
              occurredAt: new Date(event.created * 1000),
              orderId: typeof details?.metadata?.["orderId"] === "string" ? details.metadata["orderId"] : null,
            },
          };
        }
        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted": {
          const sub = event.data.object;
          const end = sub.items.data[0]?.current_period_end;
          return {
            ...base,
            type: "subscription",
            subscription: {
              kind: "subscription_updated",
              subscriptionId: sub.id,
              invoiceId: null,
              status: event.type === "customer.subscription.deleted" ? "canceled" : (SUB_STATUS[sub.status] ?? "past_due"),
              cancelAtPeriodEnd: sub.cancel_at_period_end,
              periodEnd: end ? new Date(end * 1000) : null,
              occurredAt: new Date(event.created * 1000),
              orderId: typeof sub.metadata?.["orderId"] === "string" ? sub.metadata["orderId"] : null,
            },
          };
        }
        default:
          return { ...base, type: "ignored" };
      }
    },
    async setCancelAtPeriodEnd(subscriptionId, cancel) {
      await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: cancel });
    },
    async cancelNow(subscriptionId) {
      const sub = await stripe.subscriptions.retrieve(subscriptionId);
      if (sub.status === "canceled" || sub.status === "incomplete_expired") return;
      await stripe.subscriptions.cancel(subscriptionId);
    },
    async cardUpdateUrl(customerId, subscriptionId, returnUrl) {
      // Restricted flow: the customer can only update the payment method, then returns here.
      const portal = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
        flow_data: { type: "payment_method_update", after_completion: { type: "redirect", redirect: { return_url: returnUrl } } },
      });
      void subscriptionId;
      return portal.url;
    },
  };
}

/** Development/test only. Env validation refuses PAYMENT_PROVIDER=test in staging/production. */
export function testProvider(appUrl: string): PaymentProvider {
  return {
    name: "test",
    async createCheckout(req) {
      return { url: `${appUrl}/checkout/test-payment?order=${encodeURIComponent(req.orderId)}`, sessionId: `test_${req.orderId}` };
    },
    verifyWebhook() {
      throw new Error("the test provider has no webhooks");
    },
    async closeCheckout() {},
    async setCancelAtPeriodEnd() {},
    async cancelNow() {},
    async cardUpdateUrl() {
      return null;
    },
  };
}

let cached: PaymentProvider | null = null;
export function paymentProvider(): PaymentProvider {
  if (cached) return cached;
  const e = env();
  if (e.PAYMENT_PROVIDER === "stripe") cached = stripeProvider(e.STRIPE_SECRET_KEY ?? "", e.STRIPE_WEBHOOK_SECRET ?? "");
  else if (e.PAYMENT_PROVIDER === "test") {
    if (e.APP_ENV !== "development" && e.APP_ENV !== "test") throw new Error("no payment provider configured");
    cached = testProvider(e.APP_URL);
  } else {
    // A provider implemented by an active module (e.g. razorpay from region-in).
    const found = HOOKS.find((h) => h.paymentProvider?.name === e.PAYMENT_PROVIDER)?.paymentProvider;
    if (!found) throw new Error("no payment provider configured");
    cached = found.create();
  }
  return cached;
}

/** The provider's hosted billing page (card update, D15): the only other external redirect. */
export function isAllowedBillingRedirect(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "billing.stripe.com" && u.username === "" && u.password === "" && u.port === "";
  } catch {
    return false;
  }
}

/** Only these redirect targets are ever handed to the browser after placing an order. */
export function isAllowedPaymentRedirect(url: string, appUrl: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && u.username === "" && u.password === "" && u.port === "" && (u.hostname === "checkout.stripe.com" || u.hostname === "rzp.io")) return true;
    // Pay-later orders (D16) go straight to the store's own confirmation page.
    if (u.origin === new URL(appUrl).origin && u.pathname === "/checkout/success") return true;
    return u.origin === new URL(appUrl).origin && u.pathname === "/checkout/test-payment";
  } catch {
    return false;
  }
}
