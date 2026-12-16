import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { processPaymentEvent } from "@/lib/payments/process";
import { isAllowedPaymentRedirect } from "@/lib/payments/provider";
import { RAZORPAY_API, razorpayProvider } from "@/modules/region-in/razorpay";
import { createUser, product } from "../helpers";

const SECRET = "fake-rzp-webhook-secret-0123456789abcdef";
const now = () => Math.floor(Date.now() / 1000);
const sign = (body: string, secret = SECRET) => createHmac("sha256", secret).update(body).digest("hex");
const headers = (body: string, over: Record<string, string> = {}) => new Headers({ "x-razorpay-signature": sign(body), "x-razorpay-event-id": `evt${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`, ...over });
const event = (type: string, entity: Record<string, unknown>, created = now()) => JSON.stringify({ entity: "event", event: type, created_at: created, payload: { payment_link: { entity } } });

function fakeFetch(reply: (url: string, init: RequestInit) => Record<string, unknown>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(reply(url, init)), { status: 200 });
  };
  return { f, calls };
}
const provider = (f?: (url: string, init: RequestInit) => Promise<Response>) => razorpayProvider("rzp_test_0123456789abcd", "fakeSecret0123456789abcdef", SECRET, f);

describe("IN-01 Razorpay webhooks", () => {
  it("accepts a correctly signed paid event and maps it", () => {
    const body = event("payment_link.paid", { id: "plink_ABCdef123456", reference_id: "order1", amount_paid: 118000, currency: "INR", status: "paid" });
    expect(provider().verifyWebhook(body, headers(body))).toMatchObject({ type: "payment_succeeded", orderId: "order1", sessionId: "plink_ABCdef123456", amountMinor: 118000, currency: "INR" });
  });

  it("refuses forged, missing, malformed or wrong-secret signatures, a tampered body, and a missing event id", () => {
    const body = event("payment_link.paid", { id: "plink_ABCdef123456", reference_id: "o", amount_paid: 100, currency: "INR", status: "paid" });
    const p = provider();
    expect(() => p.verifyWebhook(body, new Headers())).toThrow();
    expect(() => p.verifyWebhook(body, headers(body, { "x-razorpay-signature": sign(body, "attacker-secret") }))).toThrow();
    expect(() => p.verifyWebhook(body, headers(body, { "x-razorpay-signature": "zz" }))).toThrow();
    expect(() => p.verifyWebhook(body.replace('"amount_paid":100', '"amount_paid":1'), headers(body))).toThrow();
    const h = headers(body);
    h.delete("x-razorpay-event-id");
    expect(() => p.verifyWebhook(body, h)).toThrow();
  });

  it("refuses events older than 72 hours (Razorpay signs no timestamp header)", () => {
    const body = event("payment_link.paid", { id: "plink_ABCdef123456", reference_id: "o", amount_paid: 1, currency: "INR", status: "paid" }, now() - 73 * 3600);
    expect(() => provider().verifyWebhook(body, headers(body))).toThrow(/too old/);
  });

  it("end to end with core: amount, currency and link must match the order; replays are no-ops", async () => {
    const u = await createUser();
    const p = await product({ currency: "INR", priceMinor: 118000 });
    const o = await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status: "pending_payment", currency: "INR", subtotalMinor: 118000, taxMinor: 0, shippingMinor: 0, totalMinor: 118000, idempotencyKey: crypto.randomUUID(), paymentProvider: "razorpay", providerSessionId: "plink_Order0000001", expiresAt: new Date(Date.now() + 600_000), lines: { create: [{ productId: p.id, nameSnapshot: p.name, unitPriceMinor: 118000, quantity: 1, lineTotalMinor: 118000 }] } } });
    const run = (entity: Record<string, unknown>) => {
      const body = event("payment_link.paid", { id: "plink_Order0000001", reference_id: o.id, amount_paid: 118000, currency: "INR", status: "paid", ...entity });
      return processPaymentEvent("razorpay", provider().verifyWebhook(body, headers(body)));
    };
    expect(await run({ amount_paid: 100 })).toBe("rejected");
    expect(await run({ currency: "USD" })).toBe("rejected");
    expect(await run({ id: "plink_SomeoneElse01" })).toBe("rejected");
    const body = event("payment_link.paid", { id: "plink_Order0000001", reference_id: o.id, amount_paid: 118000, currency: "INR", status: "paid" });
    const ev = provider().verifyWebhook(body, headers(body, { "x-razorpay-event-id": "evtReplayTest000001" }));
    expect(await processPaymentEvent("razorpay", ev)).toBe("applied");
    expect(await processPaymentEvent("razorpay", ev)).toBe("duplicate");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("paid");
  });

  it("money for an order that is no longer payable is rejected AND flagged for a refund", async () => {
    const u = await createUser();
    const o = await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status: "cancelled", currency: "INR", subtotalMinor: 700, taxMinor: 0, shippingMinor: 0, totalMinor: 700, idempotencyKey: crypto.randomUUID(), paymentProvider: "razorpay", providerSessionId: "plink_Cancelled001", expiresAt: new Date() } });
    const body = event("payment_link.paid", { id: "plink_Cancelled001", reference_id: o.id, amount_paid: 700, currency: "INR", status: "paid" });
    expect(await processPaymentEvent("razorpay", provider().verifyWebhook(body, headers(body)))).toBe("rejected");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("cancelled");
    expect(await db.auditLog.count({ where: { action: "payment.refund_needed", target: `order:${o.id}` } })).toBe(1);
  });

  it("an expired link releases the order (its amount is the amount asked, not 0)", async () => {
    const u = await createUser();
    const o = await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status: "pending_payment", currency: "INR", subtotalMinor: 500, taxMinor: 0, shippingMinor: 0, totalMinor: 500, idempotencyKey: crypto.randomUUID(), paymentProvider: "razorpay", providerSessionId: "plink_Expired00001", expiresAt: new Date(Date.now() + 600_000) } });
    const body = event("payment_link.expired", { id: "plink_Expired00001", reference_id: o.id, amount: 500, amount_paid: 0, currency: "INR", status: "expired" });
    expect(await processPaymentEvent("razorpay", provider().verifyWebhook(body, headers(body)))).toBe("applied");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("cancelled");
  });
});

describe("IN-05 Razorpay API calls and redirects", () => {
  it("creates a link at the fixed API host with the stored amount, no partial payments", async () => {
    const { f, calls } = fakeFetch(() => ({ id: "plink_NewLink000001", short_url: "https://rzp.io/i/AbC123" }));
    const r = await provider(f).createCheckout({ orderId: "o1", number: "ORD-1", currency: "INR", totalMinor: 49_900, lines: [], successUrl: "http://localhost:3000/checkout/success?order=o1", cancelUrl: "x" });
    expect(r).toEqual({ url: "https://rzp.io/i/AbC123", sessionId: "plink_NewLink000001" });
    expect(calls[0]?.url).toBe(`${RAZORPAY_API}/payment_links`);
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ amount: 49_900, currency: "INR", accept_partial: false, reference_id: "o1" });
  });

  it("refuses a link on any other host, a malformed id, recurring billing, and re-opens existing links", async () => {
    for (const short_url of ["https://evil.example/pay", "http://rzp.io/i/x", "https://rzp.io.evil.example/x"]) {
      const { f } = fakeFetch(() => ({ id: "plink_NewLink000001", short_url }));
      await expect(provider(f).createCheckout({ orderId: "o", number: "n", currency: "INR", totalMinor: 1, lines: [], successUrl: "s", cancelUrl: "c" })).rejects.toThrow(/unexpected/);
    }
    const bad = fakeFetch(() => ({ id: "../admin", short_url: "https://rzp.io/i/x" }));
    await expect(provider(bad.f).createCheckout({ orderId: "o", number: "n", currency: "INR", totalMinor: 1, lines: [], successUrl: "s", cancelUrl: "c" })).rejects.toThrow();
    await expect(provider().createCheckout({ orderId: "o", number: "n", currency: "INR", totalMinor: 1, lines: [], successUrl: "s", cancelUrl: "c", recurring: { interval: "month", intervalCount: 1, trialDays: 0 } })).rejects.toThrow(/Stripe/);
    const reuse = fakeFetch(() => ({ id: "plink_Existing0001", short_url: "https://rzp.io/i/old", status: "created" }));
    expect((await provider(reuse.f).createCheckout({ orderId: "o", number: "n", currency: "INR", totalMinor: 1, lines: [], successUrl: "s", cancelUrl: "c", existingSessionId: "plink_Existing0001" })).sessionId).toBe("plink_Existing0001");
    expect(reuse.calls[0]?.init.method).toBe("GET");
    await expect(provider().createCheckout({ orderId: "o", number: "n", currency: "INR", totalMinor: 1, lines: [], successUrl: "s", cancelUrl: "c", existingSessionId: "../../x" })).rejects.toThrow();
  });

  it("closing a link (customer switched to COD): open links are cancelled; paid or unknown links refuse (RT-29)", async () => {
    const open = fakeFetch((url) => (url.endsWith("/cancel") ? { id: "plink_Close0000001", short_url: "https://rzp.io/i/c", status: "cancelled" } : { id: "plink_Close0000001", short_url: "https://rzp.io/i/c", status: "created" }));
    await provider(open.f).closeCheckout("plink_Close0000001");
    expect(open.calls.map((c) => `${c.init.method} ${c.url.replace(RAZORPAY_API, "")}`)).toEqual(["GET /payment_links/plink_Close0000001", "POST /payment_links/plink_Close0000001/cancel"]);
    const gone = fakeFetch(() => ({ id: "plink_Close0000001", short_url: "https://rzp.io/i/c", status: "expired" }));
    await provider(gone.f).closeCheckout("plink_Close0000001");
    expect(gone.calls).toHaveLength(1);
    for (const status of ["paid", "partially_paid", "weird"]) {
      const paid = fakeFetch(() => ({ id: "plink_Close0000001", short_url: "https://rzp.io/i/c", status }));
      await expect(provider(paid.f).closeCheckout("plink_Close0000001")).rejects.toThrow();
      expect(paid.calls).toHaveLength(1);
    }
    await expect(provider().closeCheckout("../x")).rejects.toThrow();
  });

  it("only Razorpay's link host (and Stripe, and our own pages) are accepted as payment redirects", () => {
    expect(isAllowedPaymentRedirect("https://rzp.io/i/AbC123", "http://localhost:3000")).toBe(true);
    for (const u of ["https://rzp.io.evil.example/x", "http://rzp.io/i/x", "https://user@rzp.io/i/x", "https://evil.example/rzp.io"]) expect(isAllowedPaymentRedirect(u, "http://localhost:3000")).toBe(false);
  });
});
