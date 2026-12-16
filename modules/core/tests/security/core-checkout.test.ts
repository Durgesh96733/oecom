import { describe, expect, it } from "vitest";
import { POST as stepPost } from "@/app/api/checkout/step/[step]/route";
import { db } from "@/lib/db";
import { expireStaleOrders } from "@/lib/checkout/engine";
import { addToCart, completeSteps, createUser, params, placeOrderVia, product, req, signIn } from "../helpers";

const step = (id: string, body: unknown, cookie: string) => stepPost(req("POST", `/api/checkout/step/${id}`, { body, cookie }), params({ step: id }));

async function readyCart(qty = 1, stock: number | null = 10) {
  const u = await createUser();
  const p = await product({ stock });
  const cookie = await addToCart(p.id, qty, await signIn(u.email));
  return { u, p, cookie };
}

describe("CORE-14 checkout steps are enforced on the server", () => {
  it("steps cannot be skipped or submitted out of order", async () => {
    const { cookie } = await readyCart();
    expect((await step("review", { acceptTerms: true }, cookie)).status).toBe(409);
    expect((await step("account", {}, cookie)).status).toBe(409);
    expect((await step("cart-review", {}, cookie)).status).toBe(200);
  });

  it("unknown or display-only steps cannot be submitted", async () => {
    const { cookie } = await readyCart();
    expect((await step("payment", {}, cookie)).status).toBe(404);
    expect((await step("made-up", {}, cookie)).status).toBe(404);
  });

  it("step input is validated strictly", async () => {
    const { cookie } = await readyCart();
    await step("cart-review", {}, cookie);
    await step("account", {}, cookie);
    expect((await step("review", { acceptTerms: false }, cookie)).status).toBe(400);
    expect((await step("review", { acceptTerms: true, discount: 100 }, cookie)).status).toBe(400);
  });

  it("an order cannot be placed before every step is complete", async () => {
    const { cookie } = await readyCart();
    await step("cart-review", {}, cookie);
    expect((await placeOrderVia(cookie)).status).toBe(409);
  });

  it("changing the cart resets checkout progress", async () => {
    const { p, cookie } = await readyCart();
    await completeSteps(cookie);
    await addToCart(p.id, 2, cookie);
    expect((await placeOrderVia(cookie)).status).toBe(409);
  });
});

describe("CORE-13 idempotency and overselling", () => {
  it("double submission creates exactly one order", async () => {
    const { u, cookie } = await readyCart();
    await completeSteps(cookie);
    const [a, b] = await Promise.all([placeOrderVia(cookie), placeOrderVia(cookie)]);
    const ids = [(await a.json()) as { orderId?: string }, (await b.json()) as { orderId?: string }].map((r) => r.orderId).filter(Boolean);
    expect(new Set(ids).size).toBe(1);
    expect(await db.order.count({ where: { userId: u.id } })).toBe(1);
  });

  it("the last unit cannot be sold twice under concurrency", async () => {
    const p = await product({ stock: 1 });
    const buyers = await Promise.all([createUser(), createUser(), createUser()]);
    const carts: string[] = [];
    for (const b of buyers) {
      const c = await addToCart(p.id, 1, await signIn(b.email));
      await completeSteps(c);
      carts.push(c);
    }
    const results = await Promise.all(carts.map((c) => placeOrderVia(c)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(0);
  });

  it("expired unpaid orders release their stock", async () => {
    const { p, cookie } = await readyCart(2, 5);
    await completeSteps(cookie);
    const { orderId } = (await (await placeOrderVia(cookie)).json()) as { orderId: string };
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(3);
    await expireStaleOrders(new Date(Date.now() + 31 * 60 * 1000));
    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("expired");
    expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock).toBe(5);
  });

  it("the payment redirect is the hosted page (or the dev test page), never an arbitrary URL", async () => {
    const { cookie } = await readyCart();
    await completeSteps(cookie);
    const body = (await (await placeOrderVia(cookie)).json()) as { redirectUrl: string };
    expect(body.redirectUrl).toMatch(/^http:\/\/localhost:3000\/checkout\/test-payment\?order=/);
  });
});
