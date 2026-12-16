import Stripe from "stripe";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { processPaymentEvent } from "@/lib/payments/process";
import { stripeProvider } from "@/lib/payments/provider";
import { createUser, product } from "../helpers";

const SECRET = "whsec_test_0123456789abcdefABCDEF";
const provider = stripeProvider("sk_test_0123456789abcdefghij", SECRET);
const stripe = new Stripe("sk_test_0123456789abcdefghij");

let order: { id: string; totalMinor: number; providerSessionId: string | null };

function event(id: string, over: Partial<{ type: string; amount: number; currency: string; orderId: string; session: string; status: string }> = {}) {
  return JSON.stringify({
    id,
    object: "event",
    type: over.type ?? "checkout.session.completed",
    data: { object: { id: over.session ?? order.providerSessionId, object: "checkout.session", payment_status: over.status ?? "paid", amount_total: over.amount ?? order.totalMinor, currency: over.currency ?? "usd", metadata: { orderId: over.orderId ?? order.id } } },
  });
}
const signed = (payload: string, secret = SECRET, timestamp?: number) =>
  new Headers({ "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret, ...(timestamp ? { timestamp } : {}) }) });

beforeEach(async () => {
  const user = await createUser();
  const p = await product({ priceMinor: 2_000 });
  order = await db.order.create({
    data: {
      number: `ORD-${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id, status: "pending_payment", currency: "USD", subtotalMinor: 4_000, taxMinor: 0, shippingMinor: 0, totalMinor: 4_000,
      idempotencyKey: crypto.randomUUID(), paymentProvider: "stripe", providerSessionId: `cs_test_${crypto.randomUUID()}`, expiresAt: new Date(Date.now() + 60_000),
      lines: { create: [{ productId: p.id, nameSnapshot: p.name, unitPriceMinor: 2_000, quantity: 2, lineTotalMinor: 4_000 }] },
    },
  });
});

const status = async () => (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status;

describe("CORE-03 payment webhooks", () => {
  it("rejects a forged signature, a missing signature and a tampered body", () => {
    const body = event("evt_forged");
    expect(() => provider.verifyWebhook(body, signed(body, "whsec_attacker_secret_000000000"))).toThrow();
    expect(() => provider.verifyWebhook(body, new Headers())).toThrow();
    const headers = signed(body);
    expect(() => provider.verifyWebhook(body.replace('"amount_total":4000', '"amount_total":1'), headers)).toThrow();
  });

  it("rejects a replayed event outside the 5-minute window", () => {
    const body = event("evt_old");
    expect(() => provider.verifyWebhook(body, signed(body, SECRET, Math.floor(Date.now() / 1000) - 600))).toThrow();
  });

  it("applies a valid event once; duplicates and replays are no-ops", async () => {
    const body = event("evt_ok_" + order.id);
    const ev = provider.verifyWebhook(body, signed(body));
    expect(await processPaymentEvent("stripe", ev)).toBe("applied");
    expect(await status()).toBe("paid");
    expect(await processPaymentEvent("stripe", ev)).toBe("duplicate");
    expect(await db.paymentEvent.count({ where: { providerEventId: ev.id } })).toBe(1);
  });

  it("concurrent deliveries of the same event apply exactly once", async () => {
    const body = event("evt_race_" + order.id);
    const ev = provider.verifyWebhook(body, signed(body));
    const results = await Promise.all([1, 2, 3, 4].map(() => processPaymentEvent("stripe", ev).catch(() => "error")));
    expect(results.filter((r) => r === "applied")).toHaveLength(1);
    expect(await status()).toBe("paid");
  });

  it.each([
    ["amount", { amount: 1 }],
    ["currency", { currency: "eur" }],
    ["session", { session: "cs_test_someone_else" }],
    ["unknown order", { orderId: "does-not-exist" }],
  ])("rejects a correctly signed event whose %s does not match the order", async (_n, over) => {
    const body = event(`evt_mismatch_${_n}_${order.id}`, over);
    const ev = provider.verifyWebhook(body, signed(body));
    expect(await processPaymentEvent("stripe", ev)).toBe("rejected");
    expect(await status()).toBe("pending_payment");
    expect(await db.auditLog.count({ where: { action: "payment.rejected" } })).toBeGreaterThan(0);
  });

  it("an out-of-order failure after success cannot un-pay the order", async () => {
    const ok = event("evt_ok2_" + order.id);
    await processPaymentEvent("stripe", provider.verifyWebhook(ok, signed(ok)));
    const fail = event("evt_fail_" + order.id, { type: "checkout.session.async_payment_failed" });
    expect(await processPaymentEvent("stripe", provider.verifyWebhook(fail, signed(fail)))).toBe("rejected");
    expect(await status()).toBe("paid");
  });

  it("a session completed without payment (e.g. pending bank transfer) does not mark the order paid", async () => {
    const body = event("evt_unpaid_" + order.id, { status: "unpaid" });
    expect(await processPaymentEvent("stripe", provider.verifyWebhook(body, signed(body)))).toBe("ignored");
    expect(await status()).toBe("pending_payment");
  });
});
