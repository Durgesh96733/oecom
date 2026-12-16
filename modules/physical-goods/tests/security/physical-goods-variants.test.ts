import { beforeEach, describe, expect, it } from "vitest";
import { POST as cartPost } from "@/app/api/cart/route";
import { db } from "@/lib/db";
import { expireStaleOrders } from "@/lib/checkout/engine";
import { createUser, placeOrderVia, req, signIn, addToCart } from "../helpers";
import { methods, physicalProduct, throughAll } from "./physical-goods-fixtures";

let m: Awaited<ReturnType<typeof methods>>;
beforeEach(async () => { m = await methods(); });

describe("PHY-02 variant integrity", () => {
  it("a product with options requires one", async () => {
    const { product } = await physicalProduct({ variants: [{ name: "S" }] });
    const res = await cartPost(req("POST", "/api/cart", { body: { productId: product.id, quantity: 1 } }));
    expect(res.status).toBe(400);
  });

  it("refuses a variant of another product and an inactive variant", async () => {
    const a = await physicalProduct({ variants: [{ name: "A1" }] });
    const b = await physicalProduct({ priceMinor: 10, variants: [{ name: "B1", priceMinor: 10 }, { name: "Gone", active: false }] });
    expect((await cartPost(req("POST", "/api/cart", { body: { productId: a.product.id, variantId: b.variants[0]?.id, quantity: 1 } }))).status).toBe(400);
    expect((await cartPost(req("POST", "/api/cart", { body: { productId: b.product.id, variantId: b.variants[1]?.id, quantity: 1 } }))).status).toBe(400);
  });

  it("charges the variant's own price, from the database", async () => {
    const { product, variants } = await physicalProduct({ priceMinor: 2_000, variants: [{ name: "Large", priceMinor: 2_700 }] });
    const u = await createUser();
    const cookie = await addToCart(product.id, 2, await signIn(u.email), variants[0]?.id);
    await throughAll(cookie, m.express.id);
    const { orderId } = (await (await placeOrderVia(cookie)).json()) as { orderId: string };
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
    expect(order.lines[0]?.unitPriceMinor).toBe(2_700);
    expect(order.lines[0]?.variantName).toBe("Large");
    expect(order.totalMinor).toBe(2 * 2_700 + 1_500);
  });
});

describe("PHY-01 variant stock under concurrency", () => {
  it("the last unit of a variant is sold exactly once", async () => {
    const { product, variants } = await physicalProduct({ variants: [{ name: "Last one", stock: 1 }] });
    const carts: string[] = [];
    for (let i = 0; i < 3; i++) {
      const u = await createUser();
      const c = await addToCart(product.id, 1, await signIn(u.email), variants[0]?.id);
      await throughAll(c, m.standard.id);
      carts.push(c);
    }
    const results = await Promise.all(carts.map((c) => placeOrderVia(c)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect((await db.variant.findUniqueOrThrow({ where: { id: variants[0]?.id ?? "" } })).stock).toBe(0);
  });

  it("an expired order gives variant stock back", async () => {
    const { product, variants } = await physicalProduct({ variants: [{ name: "Few", stock: 4 }] });
    const u = await createUser();
    const c = await addToCart(product.id, 3, await signIn(u.email), variants[0]?.id);
    await throughAll(c, m.standard.id);
    expect((await placeOrderVia(c)).status).toBe(200);
    expect((await db.variant.findUniqueOrThrow({ where: { id: variants[0]?.id ?? "" } })).stock).toBe(1);
    await expireStaleOrders(new Date(Date.now() + 31 * 60 * 1000));
    expect((await db.variant.findUniqueOrThrow({ where: { id: variants[0]?.id ?? "" } })).stock).toBe(4);
  });
});
