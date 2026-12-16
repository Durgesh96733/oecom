import { describe, expect, it, vi } from "vitest";
import { POST as offer } from "@/app/api/admin/quotes/[id]/offer/route";
import { POST as decide } from "@/app/api/quotes/[id]/[decision]/route";
import { POST as requestQuote } from "@/app/api/quotes/route";
import { db } from "@/lib/db";
import { paymentProvider } from "@/lib/payments/provider";
import { addToCart, createUser, params, product, req, signIn } from "../helpers";
import { company, completeCompanySteps } from "./b2b-experience-fixtures";

async function adminCookie() {
  const a = await createUser({ role: "admin" });
  const cookie = await signIn(a.email);
  await db.user.update({ where: { id: a.id }, data: { twoFactorEnabled: true } });
  return cookie;
}
async function requested() {
  const c = await company();
  const p1 = await product({ priceMinor: 1_000, stock: 100 });
  const p2 = await product({ priceMinor: 2_000, stock: null });
  let cookie = await addToCart(p1.id, 20, c.m.buyer.cookie);
  cookie = await addToCart(p2.id, 5, cookie);
  await completeCompanySteps(cookie, "PO-Q1");
  const res = await requestQuote(req("POST", "/api/quotes", { body: {}, cookie }));
  expect(res.status).toBe(200);
  const { quote } = (await res.json()) as { quote: { id: string } };
  return { ...c, p1, p2, quoteId: quote.id };
}
const offerAs = (cookie: string, id: string, body: unknown) => offer(req("POST", `/api/admin/quotes/${id}/offer`, { body, cookie }), params({ id }));
const decideAs = (cookie: string, id: string, decision: "accept" | "decline", body: unknown = {}) => decide(req("POST", `/api/quotes/${id}/${decision}`, { body, cookie }), params({ id, decision }));

describe("B2B-02 quotes are priced only by the store and accepted only once", () => {
  it("only store admins offer; one price per line; the total is computed by the server", async () => {
    const q = await requested();
    const body = { unitPricesMinor: [700, 1500], shippingMinor: 2_500, validDays: 14 };
    expect((await offerAs(q.m.admin.cookie, q.quoteId, body)).status).toBe(403);
    const admin = await adminCookie();
    expect((await offerAs(admin, q.quoteId, { ...body, unitPricesMinor: [700] })).status).toBe(400);
    expect((await offerAs(admin, q.quoteId, { ...body, totalMinor: 1 })).status).toBe(400);
    expect((await offerAs(admin, q.quoteId, { ...body, unitPricesMinor: [-1, 5] })).status).toBe(400);
    const res = await offerAs(admin, q.quoteId, body);
    expect(res.status).toBe(200);
    expect((await res.json()).totalMinor).toBe(20 * 700 + 5 * 1500 + 2_500);
    expect((await offerAs(admin, q.quoteId, body)).status).toBe(409);
  });

  it("buyers cannot accept; an approver accepts once: order at the offered prices, stock reserved, PO kept, hosted payment", async () => {
    const q = await requested();
    await offerAs(await adminCookie(), q.quoteId, { unitPricesMinor: [700, 1500], shippingMinor: 0, validDays: 14 });
    expect((await decideAs(q.m.buyer.cookie, q.quoteId, "accept")).status).toBe(403);
    expect((await decideAs(q.m.approver.cookie, q.quoteId, "accept", { totalMinor: 1 })).status).toBe(400);
    const spy = vi.spyOn(paymentProvider(), "createCheckout");
    const res = await decideAs(q.m.approver.cookie, q.quoteId, "accept");
    expect(res.status).toBe(200);
    const quote = await db.quote.findUniqueOrThrow({ where: { id: q.quoteId } });
    const order = await db.order.findUniqueOrThrow({ where: { id: quote.orderId ?? "" }, include: { lines: true } });
    expect(order.totalMinor).toBe(20 * 700 + 5 * 1500);
    expect(order.lines.map((l) => l.unitPriceMinor).sort((a, b) => a - b)).toEqual([700, 1500]);
    expect(order).toMatchObject({ companyId: q.company.id, poNumber: "PO-Q1", status: "pending_payment" });
    expect((await db.product.findUniqueOrThrow({ where: { id: q.p1.id } })).stock).toBe(80);
    expect(spy.mock.calls.at(-1)?.[0].totalMinor).toBe(order.totalMinor);
    // Accepting again re-opens the same order's payment; no second order, no second stock reservation.
    expect((await decideAs(q.m.admin.cookie, q.quoteId, "accept")).status).toBe(200);
    expect(await db.order.count({ where: { idempotencyKey: `quote:${q.quoteId}` } })).toBe(1);
    expect((await db.product.findUniqueOrThrow({ where: { id: q.p1.id } })).stock).toBe(80);
    expect((await decideAs(q.m.admin.cookie, q.quoteId, "decline")).status).toBe(409);
    spy.mockRestore();
  });

  it("concurrent acceptances create one order", async () => {
    const q = await requested();
    await offerAs(await adminCookie(), q.quoteId, { unitPricesMinor: [700, 1500], shippingMinor: 0, validDays: 14 });
    await Promise.all([q.m.approver.cookie, q.m.admin.cookie, q.m.approver.cookie].map((c) => decideAs(c, q.quoteId, "accept")));
    expect(await db.order.count({ where: { idempotencyKey: `quote:${q.quoteId}` } })).toBe(1);
    expect((await db.product.findUniqueOrThrow({ where: { id: q.p1.id } })).stock).toBe(80);
  });

  it("expired, declined or unoffered quotes cannot be accepted; a stored offer cannot be tampered into a different total", async () => {
    const q = await requested();
    expect((await decideAs(q.m.approver.cookie, q.quoteId, "accept")).status).toBe(409);
    await offerAs(await adminCookie(), q.quoteId, { unitPricesMinor: [700, 1500], shippingMinor: 0, validDays: 1 });
    await db.quote.update({ where: { id: q.quoteId }, data: { validUntil: new Date(Date.now() - 1000) } });
    expect((await decideAs(q.m.approver.cookie, q.quoteId, "accept")).status).toBe(409);
    await db.quote.update({ where: { id: q.quoteId }, data: { validUntil: new Date(Date.now() + 86_400_000), totalMinor: 1 } });
    expect((await decideAs(q.m.approver.cookie, q.quoteId, "accept")).status).toBe(500);
    expect(await db.order.count({ where: { idempotencyKey: `quote:${q.quoteId}` } })).toBe(0);
    const d = await requested();
    expect((await decideAs(d.m.admin.cookie, d.quoteId, "decline")).status).toBe(200);
    expect((await decideAs(d.m.admin.cookie, d.quoteId, "accept")).status).toBe(409);
  });

  it("quote requests need a completed checkout and are capped per company", async () => {
    const c = await company();
    const cookie = await addToCart((await product()).id, 1, c.m.buyer.cookie);
    expect((await requestQuote(req("POST", "/api/quotes", { body: {}, cookie }))).status).toBe(409);
    for (let i = 0; i < 20; i++) await db.quote.create({ data: { companyId: c.company.id, requestedById: c.m.buyer.user.id, currency: "USD", linesJson: "[]", stepDataJson: "{}" } });
    await completeCompanySteps(cookie);
    expect((await requestQuote(req("POST", "/api/quotes", { body: {}, cookie }))).status).toBe(409);
  });
});
