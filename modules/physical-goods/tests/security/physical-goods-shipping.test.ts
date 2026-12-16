import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { providerLines } from "@/lib/checkout/engine";
import { placeOrderVia, step } from "../helpers";
import { ADDRESS, buyer, methods, physicalProduct, throughAddress, throughAll } from "./physical-goods-fixtures";

let m: Awaited<ReturnType<typeof methods>>;
beforeEach(async () => { m = await methods(); });

describe("PHY-03 shipping cannot be tampered with", () => {
  it("only a method id is accepted — price fields are rejected", async () => {
    const { product } = await physicalProduct();
    const { cookie } = await buyer(product.id);
    await throughAddress(cookie);
    expect((await step("shipping-method", { methodId: m.standard.id, priceMinor: 0 }, cookie)).status).toBe(400);
    expect((await step("shipping-method", { methodId: m.standard.id, shippingMinor: 0 }, cookie)).status).toBe(400);
  });

  it("a method that does not serve the address country is refused", async () => {
    const { product } = await physicalProduct();
    const { cookie } = await buyer(product.id);
    await throughAddress(cookie);
    expect((await step("shipping-method", { methodId: m.germany.id }, cookie)).status).toBe(400);
  });

  it("the method step cannot be submitted before the address", async () => {
    const { product } = await physicalProduct();
    const { cookie } = await buyer(product.id);
    await step("cart-review", {}, cookie);
    await step("account", {}, cookie);
    expect((await step("shipping-method", { methodId: m.standard.id }, cookie)).status).toBe(409);
  });

  it("the order cannot be placed without the shipping steps", async () => {
    const { product } = await physicalProduct();
    const { cookie } = await buyer(product.id);
    for (const [id, body] of [["cart-review", {}], ["account", {}]] as const) await step(id, body, cookie);
    expect((await step("review", { acceptTerms: true }, cookie)).status).toBe(409);
    expect((await placeOrderVia(cookie)).status).toBe(409);
  });

  it("shipping is priced from the database at order time, including the free threshold", async () => {
    const { product } = await physicalProduct({ priceMinor: 6_000 });
    const { cookie } = await buyer(product.id, 2);
    await throughAll(cookie, m.standard.id);
    const { orderId } = (await (await placeOrderVia(cookie)).json()) as { orderId: string };
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.subtotalMinor).toBe(12_000);
    expect(order.shippingMinor).toBe(0);
    expect(order.totalMinor).toBe(12_000);
    expect(JSON.parse(order.shippingAddress ?? "{}")).toMatchObject({ city: "Springfield", country: "US" });
  });

  it("an owner disabling a method after selection blocks the order instead of using a stale price", async () => {
    const { product } = await physicalProduct();
    const { cookie } = await buyer(product.id);
    await throughAll(cookie, m.express.id);
    await db.shippingMethod.update({ where: { id: m.express.id }, data: { active: false } });
    expect((await placeOrderVia(cookie)).status).toBe(400);
  });

  it("payment line items include shipping and always sum to the order total", () => {
    const lines = providerLines({ totalMinor: 4_500, shippingMinor: 500, taxMinor: 0, lines: [{ nameSnapshot: "A", unitPriceMinor: 2_000, quantity: 2 }] });
    expect(lines).toContainEqual({ name: "Shipping", unitPriceMinor: 500, quantity: 1 });
    expect(() => providerLines({ totalMinor: 1, shippingMinor: 500, taxMinor: 0, lines: [{ nameSnapshot: "A", unitPriceMinor: 2_000, quantity: 2 }] })).toThrow();
  });

  it("unknown countries and malformed postcodes are refused", async () => {
    const { product } = await physicalProduct();
    const { cookie } = await buyer(product.id);
    await step("cart-review", {}, cookie);
    await step("account", {}, cookie);
    expect((await step("shipping-address", { address: { ...ADDRESS, country: "XX" }, save: false }, cookie)).status).toBe(400);
    expect((await step("shipping-address", { address: { ...ADDRESS, postalCode: "<script>" }, save: false }, cookie)).status).toBe(400);
  });
});
