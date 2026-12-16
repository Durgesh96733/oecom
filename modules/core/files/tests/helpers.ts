import { randomUUID } from "node:crypto";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

export const APP = "http://localhost:3000";
export const PASSWORD = "correct-horse-battery-staple-42";

let ipCounter = 0;
/** A fresh fake client IP per call, so rate limits from one test don't affect another. */
export const freshIp = () => `10.${(++ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;

export function req(method: string, path: string, opts: { body?: unknown; cookie?: string; origin?: string | null; headers?: Record<string, string>; ip?: string; raw?: string } = {}): Request {
  const headers = new Headers(opts.headers);
  if (opts.origin !== null) headers.set("origin", opts.origin ?? APP);
  if (opts.cookie) headers.set("cookie", opts.cookie);
  headers.set("x-forwarded-for", opts.ip ?? freshIp());
  let body: string | undefined;
  if (opts.raw !== undefined) body = opts.raw;
  else if (opts.body !== undefined) body = JSON.stringify(opts.body);
  if (body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  return new Request(`${APP}${path}`, { method, headers, ...(body !== undefined ? { body } : {}) });
}

export const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

export function cookiesFrom(res: Response): string {
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}
export const joinCookies = (...c: (string | undefined)[]) => c.filter(Boolean).join("; ");

export async function createUser(opts: { role?: "customer" | "admin"; verified?: boolean } = {}) {
  const email = `user-${randomUUID()}@example.test`;
  await auth.api.signUpEmail({ body: { email, password: PASSWORD, name: "Test User" } });
  return db.user.update({ where: { email }, data: { emailVerified: opts.verified ?? true, role: opts.role ?? "customer" } });
}

export async function signIn(email: string): Promise<string> {
  const res = await auth.api.signInEmail({ body: { email, password: PASSWORD }, asResponse: true });
  if (!res.ok) throw new Error(`sign-in failed: ${res.status}`);
  return cookiesFrom(res);
}

/**
 * Test product. The default kind "core-test" is claimed by no module, so core tests run the same
 * core-only checkout in every store composition. Module tests pass their own kind.
 */
export async function product(over: Partial<{ priceMinor: number; stock: number | null; currency: string; active: boolean; name: string; kind: string }> = {}) {
  return db.product.create({
    data: { slug: `p-${randomUUID().slice(0, 8)}`, kind: over.kind ?? "core-test", name: over.name ?? "Test product", priceMinor: over.priceMinor ?? 2500, currency: over.currency ?? "USD", stock: over.stock === undefined ? 10 : over.stock, active: over.active ?? true },
  });
}

/** Adds a product to a (new or existing) cart through the real API and returns the cart cookie. */
export async function addToCart(productId: string, quantity: number, cookie?: string, variantId?: string): Promise<string> {
  const { POST } = await import("@/app/api/cart/route");
  const res = await POST(req("POST", "/api/cart", { body: { productId, quantity, ...(variantId ? { variantId } : {}) }, cookie }));
  if (!res.ok) throw new Error(`add to cart failed: ${res.status} ${await res.text()}`);
  const set = cookiesFrom(res);
  return set ? joinCookies(cookie, set) : (cookie ?? "");
}

/** Submits one checkout step through the real API. */
export async function step(id: string, body: unknown, cookie: string): Promise<Response> {
  const { POST } = await import("@/app/api/checkout/step/[step]/route");
  return POST(req("POST", `/api/checkout/step/${id}`, { body, cookie }), params({ step: id }));
}

/** Runs the core checkout steps through the real API (core-only carts). */
export async function completeSteps(cookie: string) {
  const { POST } = await import("@/app/api/checkout/step/[step]/route");
  for (const [step, body] of [["cart-review", {}], ["account", {}], ["review", { acceptTerms: true }]] as const) {
    const res = await POST(req("POST", `/api/checkout/step/${step}`, { body, cookie }), params({ step }));
    if (!res.ok) throw new Error(`step ${step} failed: ${res.status} ${await res.text()}`);
  }
}

export async function placeOrderVia(cookie: string) {
  const { POST } = await import("@/app/api/checkout/route");
  return POST(req("POST", "/api/checkout", { body: {}, cookie }));
}


/**
 * Runs every checkout step that applies to this cart, in pipeline order (steps that do not apply
 * answer 404 and are skipped). Works in any store composition (shipping, company, GST steps…).
 */
export async function completeAllSteps(cookie: string, opts: { country?: string; region?: string; po?: string; gstin?: string; currency?: string; slotId?: string; bookingSlotId?: string } = {}) {
  const shippingMethod = (db as unknown as { shippingMethod?: { findFirst(a: unknown): Promise<{ id: string } | null>; create(a: unknown): Promise<{ id: string }> } }).shippingMethod;
  const country = opts.country ?? "IN";
  const currency = opts.currency ?? "INR";
  let methodId: string | null = null;
  if (shippingMethod) {
    methodId = (await shippingMethod.findFirst({ where: { countries: { contains: country }, currency, active: true } }))?.id ?? null;
    if (!methodId) methodId = (await shippingMethod.create({ data: { name: "Standard", countries: country, currency, priceMinor: 0, minDays: 2, maxDays: 5 } })).id;
  }
  // perishable-goods: a delivery window that can be booked now (created if none is open).
  const slots = (db as unknown as { deliverySlot?: { findFirst(a: unknown): Promise<{ id: string } | null>; create(a: unknown): Promise<{ id: string }> } }).deliverySlot;
  let slotId: string | null = opts.slotId ?? null;
  if (slots && !slotId) {
    const start = new Date(Date.now() + 26 * 3_600_000);
    slotId = (await slots.create({ data: { startsAt: start, endsAt: new Date(start.getTime() + 3 * 3_600_000), capacity: 1_000 } })).id;
  }
  // services-booking: a free slot for the service in this cart (created if not given).
  const bookingSlots = (db as unknown as { bookingSlot?: { create(a: unknown): Promise<{ id: string }> } }).bookingSlot;
  let bookingSlotId: string | null = opts.bookingSlotId ?? null;
  if (bookingSlots && !bookingSlotId) {
    const { findCart, readCartToken } = await import("@/lib/cart");
    const cart = await findCart(readCartToken(new Headers({ cookie })));
    const svc = cart?.lines.find((l) => l.product.kind === "service");
    if (svc) {
      const start = new Date(Date.now() + 30 * 3_600_000);
      bookingSlotId = (await bookingSlots.create({ data: { productId: svc.productId, startsAt: start, endsAt: new Date(start.getTime() + 3_600_000), capacity: 100 } })).id;
    }
  }
  const bodies: [string, unknown][] = [
    ["cart-review", {}],
    ["account", {}],
    ["booking-slot", { slotId: bookingSlotId ?? "none" }],
    ["company-po", opts.po ? { poNumber: opts.po } : {}],
    ["gst-details", opts.gstin ? { gstin: opts.gstin } : {}],
    ["shipping-address", { address: { fullName: "Asha Rao", line1: "12 MG Road", city: "Pune", region: opts.region ?? "Maharashtra", postalCode: "411001", country }, save: false }],
    ["delivery-slot", { slotId }],
    ["shipping-method", { methodId }],
    ["review", { acceptTerms: true }],
  ];
  for (const [id, body] of bodies) {
    const res = await step(id, body, cookie);
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`step ${id} failed: ${res.status} ${await res.text()}`);
  }
}

/** Places the order with a payment method ("online" by default). */
export async function placeOrderWith(cookie: string, method?: string) {
  const { POST } = await import("@/app/api/checkout/route");
  return POST(req("POST", "/api/checkout", { body: method ? { method } : {}, cookie }));
}
