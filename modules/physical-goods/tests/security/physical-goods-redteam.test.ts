import { beforeEach, describe, expect, it } from "vitest";
import { POST as exportPost } from "@/app/api/account/export/route";
import { POST as deletePost } from "@/app/api/account/delete/route";
import { db } from "@/lib/db";
import { addToCart, createUser, placeOrderVia, req, signIn } from "../helpers";
import { ADDRESS, methods, physicalProduct, throughAll } from "./physical-goods-fixtures";

let m: Awaited<ReturnType<typeof methods>>;
beforeEach(async () => { m = await methods(); });

describe("red-team: physical-goods (Phase 3)", () => {
  it("RT-19: deleting a variant never lets its cart line fall back to the base price", async () => {
    const { product, variants } = await physicalProduct({ priceMinor: 1_000, variants: [{ name: "Premium", priceMinor: 9_000 }] });
    const u = await createUser();
    const cookie = await addToCart(product.id, 1, await signIn(u.email), variants[0]?.id);
    await throughAll(cookie, m.express.id);
    await db.variant.delete({ where: { id: variants[0]?.id ?? "" } });
    const res = await placeOrderVia(cookie);
    expect(res.status).not.toBe(200);
    expect(await db.order.count({ where: { userId: u.id, totalMinor: { lt: 9_000 } } })).toBe(0);
  });

  it("RT-20: a line added before the product got options cannot be bought at the base price", async () => {
    const { product } = await physicalProduct({ priceMinor: 1_000 });
    const u = await createUser();
    const cookie = await addToCart(product.id, 1, await signIn(u.email));
    await db.variant.create({ data: { productId: product.id, sku: `${product.id}-late`, name: "Only option", priceMinor: 5_000 } });
    await throughAll(cookie, m.express.id).catch(() => undefined);
    expect((await placeOrderVia(cookie)).status).not.toBe(200);
  });

  it("RT-21: data export includes saved addresses", async () => {
    const u = await createUser();
    await db.address.create({ data: { ...ADDRESS, userId: u.id } });
    const res = await exportPost(req("POST", "/api/account/export", { body: {}, cookie: await signIn(u.email) }));
    const data = (await res.json()) as Record<string, unknown>;
    expect(JSON.stringify(data)).toContain("Springfield");
  });

  it("RT-22: deleting an account removes saved addresses and redacts finished orders' shipping snapshots", async () => {
    const u = await createUser();
    await db.address.create({ data: { ...ADDRESS, userId: u.id } });
    const finished = await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status: "fulfilled", currency: "USD", subtotalMinor: 1, taxMinor: 0, shippingMinor: 0, totalMinor: 1, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date(), shippingAddress: JSON.stringify(ADDRESS) } });
    const toShip = await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status: "paid", currency: "USD", subtotalMinor: 1, taxMinor: 0, shippingMinor: 0, totalMinor: 1, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date(), shippingAddress: JSON.stringify(ADDRESS) } });
    const res = await deletePost(req("POST", "/api/account/delete", { body: { confirm: "DELETE MY ACCOUNT" }, cookie: await signIn(u.email) }));
    expect(res.status).toBe(200);
    expect(await db.address.count({ where: { userId: u.id } })).toBe(0);
    expect(JSON.parse((await db.order.findUniqueOrThrow({ where: { id: finished.id } })).shippingAddress ?? "{}")).toEqual({ country: "US" });
    // A paid order still has to be delivered, so its address is kept until it ships.
    expect((await db.order.findUniqueOrThrow({ where: { id: toShip.id } })).shippingAddress).toContain("Springfield");
  });
});
