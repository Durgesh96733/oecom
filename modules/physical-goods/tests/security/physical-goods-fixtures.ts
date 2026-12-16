import { db } from "@/lib/db";
import { addToCart, createUser, product, signIn, step } from "../helpers";

export const ADDRESS = { fullName: "Jane Doe", line1: "1 Main St", city: "Springfield", postalCode: "12345", country: "US" };

export async function physicalProduct(opts: { priceMinor?: number; variants?: { name: string; priceMinor?: number | null; stock?: number | null; active?: boolean }[] } = {}) {
  const p = await product({ kind: "physical", priceMinor: opts.priceMinor ?? 2_000 });
  const variants = [];
  for (const [i, v] of (opts.variants ?? []).entries()) {
    variants.push(await db.variant.create({ data: { productId: p.id, sku: `${p.id}-${i}`, name: v.name, priceMinor: v.priceMinor ?? null, stock: v.stock === undefined ? 10 : v.stock, active: v.active ?? true } }));
  }
  return { product: p, variants };
}

export async function methods() {
  await db.shippingMethod.deleteMany({});
  const standard = await db.shippingMethod.create({ data: { name: "Standard", countries: "US", currency: "USD", priceMinor: 500, freeOverMinor: 10_000, minDays: 3, maxDays: 5 } });
  const express = await db.shippingMethod.create({ data: { name: "Express", countries: "US", currency: "USD", priceMinor: 1_500, minDays: 1, maxDays: 2 } });
  const germany = await db.shippingMethod.create({ data: { name: "DE only", countries: "DE", currency: "USD", priceMinor: 1, minDays: 1, maxDays: 2 } });
  return { standard, express, germany };
}

/** Signed-in buyer with one physical item in the cart. */
export async function buyer(productId: string, quantity = 1, variantId?: string) {
  const u = await createUser();
  const cookie = await addToCart(productId, quantity, await signIn(u.email), variantId);
  return { u, cookie };
}

export async function throughAddress(cookie: string, address: Record<string, unknown> = ADDRESS) {
  for (const [id, body] of [["cart-review", {}], ["account", {}], ["shipping-address", { address, save: true }]] as const) {
    const res = await step(id, body, cookie);
    if (!res.ok) throw new Error(`${id}: ${res.status} ${await res.text()}`);
  }
}

export async function throughAll(cookie: string, methodId: string) {
  await throughAddress(cookie);
  for (const [id, body] of [["shipping-method", { methodId }], ["review", { acceptTerms: true }]] as const) {
    const res = await step(id, body, cookie);
    if (!res.ok) throw new Error(`${id}: ${res.status} ${await res.text()}`);
  }
}
