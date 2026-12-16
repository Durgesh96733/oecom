import "server-only";
import { createHash } from "node:crypto";
import { CHECKOUT_STEPS } from "@/generated/checkout-steps";
import { STEP_HANDLERS } from "@/generated/checkout-handlers";
import { HOOKS } from "@/generated/hooks";
import { audit } from "../audit";
import { findCartFor } from "../cart";
import { db, type Tx } from "../db";
import { env } from "../env";
import { AppError, badRequest, conflict, notFound, unauthorized } from "../http/errors";
import { orderNumber, transitionOrder, UNPAID_OFFLINE, type OrderState } from "../orders";
import { paymentProvider, type CheckoutRequest } from "../payments/provider";
import { releaseStock } from "../payments/process";
import { log } from "../log";
import { assertCan } from "../policy";
import { sum } from "../money";
import { cartFacts, priceCart, type PricedCart } from "../pricing";
import type { Actor } from "../session";

/**
 * Generic checkout engine. The pipeline itself is data (src/generated/checkout-steps.tsx,
 * assembled from the active modules). The engine enforces, on the server:
 * - only applicable steps can be submitted, in order (no skipping)
 * - step input is validated by the step's strict schema
 * - any cart change resets progress (cart version)
 * - the order is re-priced from the database inside the order transaction
 * - stock is reserved with a conditional update (no overselling under concurrency)
 * - one order per cart version (idempotency key), even under double submission
 */
const ORDER_TTL_MS = 30 * 60 * 1000;

type CartForCheckout = NonNullable<Awaited<ReturnType<typeof findCartFor>>>;

/** A step applies if its `when` is "always" or a fact the active modules derived from the cart. */
function stepApplies(when: string, facts: ReadonlySet<string>): boolean {
  return when === "always" || facts.has(when);
}

export function applicableSteps(facts: ReadonlySet<string>) {
  return CHECKOUT_STEPS.filter((s) => stepApplies(s.when, facts));
}

/** Facts from the cart's items, plus facts about the cart's buyer (e.g. "buyer-is-company"). */
export async function factsForCart(cart: { userId: string | null; lines: { product: { kind: string } }[] }): Promise<Set<string>> {
  const facts = cartFacts(cart.lines.map((l) => ({ kind: l.product.kind })));
  if (cart.userId) for (const h of HOOKS) for (const f of (await h.buyerFacts?.(db, cart.userId)) ?? []) facts.add(f);
  return facts;
}

async function loadCartForCheckout(actor: Actor, cartToken: string | null): Promise<CartForCheckout> {
  const cart = await findCartFor(actor, cartToken);
  if (!cart) throw notFound();
  assertCan(actor, "checkout:submit", { type: "checkout", ownerId: cart.userId, holdsCartToken: true });
  return cart;
}

export async function loadProgress(cart: { id: string; version: number }) {
  const existing = await db.checkoutSession.findUnique({ where: { cartId: cart.id } });
  if (existing && existing.cartVersion === cart.version) {
    return { completed: JSON.parse(existing.completedSteps) as string[], data: JSON.parse(existing.data) as Record<string, unknown> };
  }
  // No progress yet, or the cart changed since: start over.
  await db.checkoutSession.upsert({
    where: { cartId: cart.id },
    create: { cartId: cart.id, cartVersion: cart.version },
    update: { cartVersion: cart.version, completedSteps: "[]", data: "{}" },
  });
  return { completed: [] as string[], data: {} as Record<string, unknown> };
}

export async function submitStep(actor: Actor, cartToken: string | null, stepId: string, rawInput: unknown) {
  const cart = await loadCartForCheckout(actor, cartToken);
  const steps = applicableSteps(await factsForCart(cart));
  const idx = steps.findIndex((s) => s.id === stepId);
  const handler = Object.prototype.hasOwnProperty.call(STEP_HANDLERS, stepId) ? STEP_HANDLERS[stepId] : undefined;
  if (idx < 0 || !handler) throw notFound();
  const progress = await loadProgress(cart);
  for (const prev of steps.slice(0, idx)) {
    if (Object.prototype.hasOwnProperty.call(STEP_HANDLERS, prev.id) && !progress.completed.includes(prev.id)) {
      throw conflict("Please complete the previous steps first.", "step_out_of_order");
    }
  }
  const input = handler.schema.parse(rawInput);
  const stored = await handler.handle({ actor, cart: { id: cart.id, userId: cart.userId, version: cart.version }, data: progress.data }, input);
  // Steps after this one must be redone if an earlier step changes.
  const completed = [...progress.completed.filter((id) => steps.findIndex((s) => s.id === id) < idx), stepId];
  await db.checkoutSession.update({
    where: { cartId: cart.id },
    data: { completedSteps: JSON.stringify(completed), data: JSON.stringify({ ...progress.data, [stepId]: stored }) },
  });
  return { completed };
}

/** Expires unpaid orders past their deadline and releases their stock. Bounded work per call. */
export async function expireStaleOrders(now = new Date()): Promise<number> {
  const stale = await db.order.findMany({ where: { status: "pending_payment", expiresAt: { lt: now } }, take: 50 });
  for (const o of stale) {
    await db.$transaction(async (tx) => {
      await transitionOrder(tx, o, "expired", null, "payment window elapsed");
      await releaseStock(tx, o.id);
    }).catch(() => undefined);
  }
  return stale.length;
}

/**
 * Line items sent to the payment provider: products plus explicit shipping and tax lines. Their sum
 * must equal the stored order total, otherwise we refuse to create the payment session.
 */
export function providerLines(order: { totalMinor: number; shippingMinor: number; taxMinor: number; lines: { nameSnapshot: string; unitPriceMinor: number; quantity: number; lineTotalMinor?: number; discountMinor?: number }[] }) {
  // A discounted line (D17) is sent as one item for its net amount: providers take no negative lines,
  // and a share of a discount need not divide evenly by the quantity.
  const lines = order.lines.map((l) =>
    l.discountMinor
      ? { name: `${l.nameSnapshot} × ${l.quantity} (discounted)`, unitPriceMinor: (l.lineTotalMinor ?? l.unitPriceMinor * l.quantity) - l.discountMinor, quantity: 1 }
      : { name: l.nameSnapshot, unitPriceMinor: l.unitPriceMinor, quantity: l.quantity },
  );
  if (order.shippingMinor > 0) lines.push({ name: "Shipping", unitPriceMinor: order.shippingMinor, quantity: 1 });
  if (order.taxMinor > 0) lines.push({ name: "Tax", unitPriceMinor: order.taxMinor, quantity: 1 });
  if (sum(lines.map((l) => l.unitPriceMinor * l.quantity)) !== order.totalMinor) throw new AppError(500, "Something went wrong.", "total_mismatch");
  return lines;
}

/**
 * The cart is bound to the signed-in actor and every applicable step is complete. Used before
 * placing an order, and by modules that turn a completed checkout into something else (quotes).
 */
export async function checkoutReady(actor: Actor, cartToken: string | null) {
  if (actor.kind !== "user") throw unauthorized();
  const cart = await loadCartForCheckout(actor, cartToken);
  if (cart.userId !== actor.id) throw conflict("Please complete the account step first.", "step_out_of_order");
  const progress = await loadProgress(cart);
  for (const s of applicableSteps(await factsForCart(cart))) {
    if (Object.prototype.hasOwnProperty.call(STEP_HANDLERS, s.id) && !progress.completed.includes(s.id)) {
      throw conflict("Please complete every checkout step first.", "steps_incomplete");
    }
  }
  return { cart, progress };
}

/**
 * Creates a pending order inside `tx` from already server-priced lines: reserves stock
 * (conditional decrements), runs module onOrderCreated hooks and audits. Shared by the cart
 * checkout and by modules that build orders from stored, server-side data (e.g. accepted quotes).
 */
export async function createOrderInTx(
  tx: Tx,
  args: { actor: Actor & { kind: "user" }; idempotencyKey: string; priced: PricedCart; stepData: Readonly<Record<string, unknown>>; ip: string; paymentMethod?: string; cartId?: string | null },
) {
  const { actor, priced } = args;
  const products = await tx.product.findMany({ where: { id: { in: priced.lines.map((l) => l.productId) } } });
  for (const line of priced.lines) {
    const input = { productId: line.productId, variantId: line.variantId, quantity: line.quantity, buyerId: actor.id };
    let handled = false;
    for (const h of HOOKS) if (!handled) handled = (await h.reserveStock?.(tx, input)) ?? false;
    if (handled) continue;
    const p = products.find((x) => x.id === line.productId);
    if (p?.stock === null || p?.stock === undefined) continue;
    // Conditional decrement: succeeds only if enough stock remains at commit time.
    const r = await tx.product.updateMany({ where: { id: line.productId, stock: { gte: line.quantity } }, data: { stock: { decrement: line.quantity } } });
    if (r.count !== 1) throw conflict(`"${line.name}" is out of stock.`, "out_of_stock");
  }
  const created = await tx.order.create({
    data: {
      number: orderNumber(),
      userId: actor.id,
      status: "pending_payment",
      currency: priced.currency,
      subtotalMinor: priced.subtotalMinor,
      taxMinor: priced.taxMinor,
      shippingMinor: priced.shippingMinor,
      discountMinor: priced.discountMinor,
      totalMinor: priced.totalMinor,
      idempotencyKey: args.idempotencyKey,
      paymentProvider: args.paymentMethod ?? paymentProvider().name,
      expiresAt: new Date(Date.now() + ORDER_TTL_MS),
      lines: {
        create: priced.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, variantName: l.variantName, nameSnapshot: l.name, unitPriceMinor: l.unitPriceMinor, quantity: l.quantity, lineTotalMinor: l.lineTotalMinor, discountMinor: l.discountMinor })),
      },
    },
    include: { lines: true },
  });
  for (const h of HOOKS) await h.onOrderCreated?.(tx, { orderId: created.id, stepData: args.stepData, actor, cartId: args.cartId ?? null });
  await audit({ actor, action: "order.created", target: `order:${created.id}`, detail: { total: created.totalMinor, currency: created.currency }, ip: args.ip }, tx);
  return created;
}

/** Opens (or re-opens) the provider's hosted payment for a pending order. Amounts come only from the stored order. */
export async function startPayment(order: { id: string; number: string; currency: string; totalMinor: number; shippingMinor: number; taxMinor: number; providerSessionId: string | null; lines: { nameSnapshot: string; unitPriceMinor: number; quantity: number; lineTotalMinor?: number; discountMinor?: number }[] }, cancelPath = "/checkout") {
  const e = env();
  let recurring: CheckoutRequest["recurring"] = null;
  for (const h of HOOKS) {
    recurring = (await h.checkoutRecurring?.(db, order.id)) ?? null;
    if (recurring) break;
  }
  const session = await paymentProvider().createCheckout({
    recurring,
    existingSessionId: order.providerSessionId,
    orderId: order.id,
    number: order.number,
    currency: order.currency,
    totalMinor: order.totalMinor,
    lines: providerLines(order),
    successUrl: `${e.APP_URL}/checkout/success?order=${encodeURIComponent(order.id)}`,
    cancelUrl: `${e.APP_URL}${cancelPath}`,
  });
  if (order.providerSessionId && order.providerSessionId !== session.sessionId) {
    throw new AppError(502, "The payment provider returned an unexpected session. Please try again.", "provider_mismatch");
  }
  if (!order.providerSessionId) await db.order.update({ where: { id: order.id }, data: { providerSessionId: session.sessionId } });
  return { orderId: order.id, number: order.number, redirectUrl: session.url };
}

export async function placeOrder(actor: Actor, cartToken: string | null, ip: string, method: string = "online") {
  if (actor.kind !== "user") throw unauthorized();
  if (method !== "online") return placeOfflineOrder(actor, cartToken, ip, method);
  const { cart, progress } = await checkoutReady(actor, cartToken);
  await expireStaleOrders();
  const idempotencyKey = createHash("sha256").update(`${cart.id}:${cart.version}`).digest("base64url");

  let order = await db.order.findUnique({ where: { idempotencyKey }, include: { lines: true } });
  if (order && order.userId !== actor.id) throw notFound();
  if (!order) {
    try {
      order = await db.$transaction(async (tx) => {
        const priced = await priceCart(cart.id, tx, progress.data);
        // Module gates on the exact cart being ordered (e.g. company approval of this version and total).
        for (const h of HOOKS) await h.beforePlaceOrder?.(tx, { cartId: cart.id, cartVersion: cart.version, actor, priced, stepData: progress.data });
        return createOrderInTx(tx, { actor, idempotencyKey, priced, stepData: progress.data, ip, cartId: cart.id });
      });
    } catch (err) {
      if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") {
        order = await db.order.findUnique({ where: { idempotencyKey }, include: { lines: true } });
        if (!order || order.userId !== actor.id) throw notFound();
      } else throw err;
    }
  }
  if (order.status === "expired" || order.status === "cancelled") {
    // Let the customer start again: a new cart version yields a new idempotency key.
    await db.cart.update({ where: { id: cart.id }, data: { version: { increment: 1 } } });
    throw conflict("Your previous checkout expired. Please review your cart and try again.", "order_expired");
  }
  if (order.status !== "pending_payment") throw conflict("This order has already been paid.", "order_closed");
  return startPayment(order);
}

/** Pay-later methods (D16) offered by active modules, e.g. cash on delivery or invoice terms. */
export const OFFLINE_METHODS = HOOKS.flatMap((h) => (h.offlinePayment ? [h.offlinePayment] : []));

/**
 * Pay-later order (D16): same checks, pricing, approvals and stock reservation as an online order,
 * plus the method's own eligibility rule, all inside one transaction. The order is confirmed
 * without payment (no expiry); it becomes paid only when an admin records the payment.
 */
async function placeOfflineOrder(actor: Actor & { kind: "user" }, cartToken: string | null, ip: string, method: string) {
  const offline = OFFLINE_METHODS.find((m) => m.method === method);
  if (!offline) throw badRequest("That payment method is not available.", "method_unavailable");
  const { cart, progress } = await checkoutReady(actor, cartToken);
  await expireStaleOrders();
  const onlineKey = createHash("sha256").update(`${cart.id}:${cart.version}`).digest("base64url");
  const idempotencyKey = createHash("sha256").update(`${cart.id}:${cart.version}:${method}`).digest("base64url");
  const existing = await db.order.findUnique({ where: { idempotencyKey } });
  if (existing) {
    if (existing.userId !== actor.id) throw notFound();
    return { orderId: existing.id, number: existing.number, redirectUrl: `${env().APP_URL}/checkout/success?order=${encodeURIComponent(existing.id)}` };
  }
  // An unpaid online attempt for the same cart must first be closed at the provider, so the customer
  // cannot pay it later as well (RT-29). If that cannot be confirmed (already paid, provider down),
  // the switch is refused and the online order stays as it is.
  const pending = await db.order.findUnique({ where: { idempotencyKey: onlineKey } });
  if (pending && pending.userId === actor.id && pending.status === "pending_payment" && pending.providerSessionId) {
    const provider = paymentProvider();
    try {
      if (pending.paymentProvider !== provider.name) throw new Error("order was started with another provider");
      await provider.closeCheckout(pending.providerSessionId);
    } catch (e) {
      log.warn("could not close the online checkout before switching to a pay-later method", { orderId: pending.id, err: e });
      throw conflict("Your online payment for this cart is still open or already in progress. Please finish it, or try again in a few minutes.", "payment_in_progress");
    }
  }
  const order = await db.$transaction(async (tx) => {
    // ...and its stock is given back.
    const online = await tx.order.findUnique({ where: { idempotencyKey: onlineKey } });
    if (online && online.userId === actor.id && online.status === "pending_payment") {
      await transitionOrder(tx, online, "cancelled", actor, `switched to ${method}`);
      await releaseStock(tx, online.id);
    }
    const priced = await priceCart(cart.id, tx, progress.data);
    for (const h of HOOKS) await h.beforePlaceOrder?.(tx, { cartId: cart.id, cartVersion: cart.version, actor, priced, stepData: progress.data });
    const kinds = [...new Set((await tx.cartLine.findMany({ where: { cartId: cart.id }, select: { product: { select: { kind: true } } } })).map((l) => l.product.kind))];
    const reason = await offline.eligible(tx, { actor, priced, cartKinds: kinds, stepData: progress.data });
    if (reason) throw conflict(reason, "method_unavailable");
    const created = await createOrderInTx(tx, { actor, idempotencyKey, priced, stepData: progress.data, ip, paymentMethod: method, cartId: cart.id });
    // Recurring billing needs an online payment method.
    for (const h of HOOKS) if (await h.checkoutRecurring?.(tx, created.id)) throw conflict("Subscriptions must be paid online.", "method_unavailable");
    await transitionOrder(tx, created, "confirmed_unpaid", actor, `pay later: ${method}`);
    // Expiry only applies to pending_payment orders; a due date is set for invoice terms.
    if (offline.dueDays) await tx.order.update({ where: { id: created.id }, data: { paymentDueAt: new Date(Date.now() + offline.dueDays * 86_400_000) } });
    await tx.cartLine.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({ where: { id: cart.id }, data: { version: { increment: 1 } } });
    return created;
  });
  return { orderId: order.id, number: order.number, redirectUrl: `${env().APP_URL}/checkout/success?order=${encodeURIComponent(order.id)}` };
}

/**
 * Records the payment of a pay-later order (admin, D16). The amount must equal the order total;
 * one offline payment event per order (unique id) makes it idempotent; "order paid" hooks run now.
 */
export async function recordOfflinePayment(actor: Actor & { kind: "user" }, orderId: string, amountMinor: number, reference: string, ip: string) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw notFound();
    if (!UNPAID_OFFLINE.includes(order.status as OrderState)) throw conflict("This order is not waiting for an offline payment.", "not_unpaid");
    if (amountMinor !== order.totalMinor) throw badRequest("The amount must equal the order total.", "amount_mismatch");
    await tx.paymentEvent.create({ data: { provider: "offline", providerEventId: `offline:${order.id}`, type: "payment_succeeded", orderId: order.id, outcome: "applied" } });
    await transitionOrder(tx, order, order.status === "shipped_unpaid" ? "fulfilled" : "paid", actor, `payment recorded (${order.paymentProvider}): ${reference}`);
    for (const h of HOOKS) await h.onOrderPaid?.(tx, { orderId: order.id });
    await audit({ actor, action: "order.status_changed", target: `order:${order.id}`, detail: { offlinePayment: amountMinor, reference }, ip }, tx);
    return { status: order.status === "shipped_unpaid" ? "fulfilled" : "paid" };
  });
}

/** Cancels an unpaid pay-later order (admin): stock goes back. */
export async function cancelOfflineOrder(actor: Actor & { kind: "user" }, orderId: string, reason: string) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw notFound();
    if (!UNPAID_OFFLINE.includes(order.status as OrderState)) throw conflict("Only unpaid pay-later orders can be cancelled here.", "not_unpaid");
    await transitionOrder(tx, order, "cancelled", actor, reason);
    await releaseStock(tx, order.id);
    return { status: "cancelled" };
  });
}

