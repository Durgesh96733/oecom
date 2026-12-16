import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { conflict } from "@/lib/http/errors";
import type { PaymentProvider, VerifiedPaymentEvent } from "@/lib/payments/provider";

/**
 * Razorpay through hosted Payment Links (D16): the customer pays on Razorpay's own page (UPI,
 * cards, netbanking), so the store never handles payment details or loads Razorpay's script.
 * - API calls go only to this fixed host, over HTTPS, with a timeout and no redirects (ssrf-guard)
 * - amounts come only from the stored order; partial payments are disabled
 * - webhooks: HMAC-SHA256 of the raw body with the webhook secret, compared in constant time;
 *   Razorpay signs no timestamp, so replays are stopped by core's event-id idempotency plus a
 *   72-hour age limit on the signed `created_at`
 */
export const RAZORPAY_API = "https://api.razorpay.com/v1";
export const WEBHOOK_MAX_AGE_SECONDS = 72 * 3600;
const LINK_HOSTS = new Set(["rzp.io"]);
const ID_RE = /^plink_[A-Za-z0-9]{8,30}$/;

/** The only fields of a Razorpay payment link we read; anything else in the response is ignored. */
const LinkResponse = z.object({ id: z.string().regex(ID_RE), short_url: z.string().max(200), status: z.string().max(20).optional() });

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function razorpayProvider(keyId: string, keySecret: string, webhookSecret: string, fetchImpl: FetchLike = fetch): PaymentProvider {
  const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  async function api(path: string, init: { method: "GET" | "POST"; body?: unknown }) {
    const res = await fetchImpl(`${RAZORPAY_API}${path}`, {
      method: init.method,
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { authorization: auth, "content-type": "application/json" },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    if (!res.ok) throw new Error(`razorpay ${init.method} ${path.split("/")[1]} failed: ${res.status}`);
    const parsed = LinkResponse.safeParse(await res.json());
    if (!parsed.success) throw new Error("razorpay returned an unexpected payment link");
    return parsed.data;
  }
  const link = (r: z.infer<typeof LinkResponse>) => {
    const url = URL.canParse(r.short_url) ? new URL(r.short_url) : null;
    if (!url || url.protocol !== "https:" || url.username || url.password || url.port || !LINK_HOSTS.has(url.hostname)) throw new Error("razorpay returned an unexpected payment link");
    return { url: url.toString(), sessionId: r.id };
  };

  return {
    name: "razorpay",
    async createCheckout(req) {
      if (req.recurring) throw conflict("Subscriptions need Stripe; Razorpay is used for one-time payments here.", "recurring_unsupported");
      if (req.existingSessionId) {
        if (!ID_RE.test(req.existingSessionId)) throw new Error("invalid stored payment link id");
        const existing = await api(`/payment_links/${req.existingSessionId}`, { method: "GET" });
        if (existing.status !== "created") throw conflict("This payment link is no longer open. Please start checkout again.", "link_closed");
        return link(existing);
      }
      return link(
        await api("/payment_links", {
          method: "POST",
          body: {
            amount: req.totalMinor,
            currency: req.currency,
            accept_partial: false,
            reference_id: req.orderId,
            description: `Order ${req.number}`.slice(0, 2048),
            callback_url: req.successUrl,
            callback_method: "get",
            expire_by: Math.floor(Date.now() / 1000) + 31 * 60,
            notes: { orderId: req.orderId },
            reminder_enable: false,
          },
        }),
      );
    },
    async closeCheckout(sessionId) {
      if (!ID_RE.test(sessionId)) throw new Error("invalid stored payment link id");
      const current = await api(`/payment_links/${sessionId}`, { method: "GET" });
      if (current.status === "cancelled" || current.status === "expired") return;
      if (current.status !== "created") throw new Error(`payment link is ${current.status ?? "unknown"}`);
      await api(`/payment_links/${sessionId}/cancel`, { method: "POST", body: {} });
    },
    verifyWebhook(rawBody, headers): VerifiedPaymentEvent {
      const sig = headers.get("x-razorpay-signature") ?? "";
      const eventId = headers.get("x-razorpay-event-id") ?? "";
      if (!/^[a-f0-9]{64}$/.test(sig) || !/^[A-Za-z0-9_-]{6,64}$/.test(eventId)) throw new Error("missing or malformed signature");
      const expected = createHmac("sha256", webhookSecret).update(rawBody, "utf8").digest();
      const given = Buffer.from(sig, "hex");
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error("bad signature");
      const event = JSON.parse(rawBody) as { event?: unknown; created_at?: unknown; payload?: { payment_link?: { entity?: Record<string, unknown> } } };
      const created = typeof event.created_at === "number" ? event.created_at : 0;
      if (Math.floor(Date.now() / 1000) - created > WEBHOOK_MAX_AGE_SECONDS) throw new Error("event too old");
      const base = { id: `rzp_${eventId}`, orderId: null, sessionId: null, amountMinor: null, currency: null };
      const e = event.payload?.payment_link?.entity;
      if (!e || typeof event.event !== "string") return { ...base, type: "ignored" };
      const common = {
        id: base.id,
        orderId: typeof e["reference_id"] === "string" ? e["reference_id"] : null,
        sessionId: typeof e["id"] === "string" ? e["id"] : null,
        amountMinor: typeof e["amount_paid"] === "number" ? e["amount_paid"] : null,
        currency: typeof e["currency"] === "string" ? e["currency"].toUpperCase() : null,
      };
      if (event.event === "payment_link.paid" && e["status"] === "paid") return { ...common, type: "payment_succeeded" };
      // A closed link reports what it asked for (amount), like Stripe's expired sessions, so core's
      // order/amount match still applies; nothing was paid.
      if (event.event === "payment_link.expired" || event.event === "payment_link.cancelled") return { ...common, amountMinor: typeof e["amount"] === "number" ? e["amount"] : null, type: "payment_failed" };
      return { ...base, type: "ignored" };
    },
    async setCancelAtPeriodEnd() {
      throw conflict("Subscriptions need Stripe.", "recurring_unsupported");
    },
    async cancelNow() {
      /* Razorpay is not used for subscriptions here: nothing to cancel. */
    },
    async cardUpdateUrl() {
      return null;
    },
  };
}
