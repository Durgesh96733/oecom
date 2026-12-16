import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import type { Actor } from "./session";
import { env } from "./env";
import { badRequest } from "./http/errors";
import { HOOKS } from "@/generated/hooks";
import { DEFAULT_LINE_QUANTITY, MAX_QUANTITY } from "./money";

/**
 * Server-side cart. The browser holds only an opaque 256-bit random token in an HttpOnly cookie;
 * the database stores its SHA-256 hash, so a database leak does not reveal usable cart tokens.
 * Cart lines hold product ids and quantities only — never prices.
 */
export const MAX_CART_LINES = 50;

export function cartCookieName(): string {
  return env().APP_URL.startsWith("https://") ? "__Host-cart" : "cart";
}

export const hashCartToken = (token: string) => createHash("sha256").update(token).digest("base64url");

export function readCartToken(headers: Headers): string | null {
  const cookie = headers.get("cookie") ?? "";
  const name = cartCookieName();
  for (const part of cookie.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) {
      const token = v.join("=");
      return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
    }
  }
  return null;
}

export function cartCookieHeader(token: string): string {
  const secure = env().APP_URL.startsWith("https://");
  return `${cartCookieName()}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${secure ? "; Secure" : ""}`;
}

export async function findCart(token: string | null) {
  if (!token) return null;
  return db.cart.findUnique({ where: { tokenHash: hashCartToken(token) }, include: { lines: { include: { product: true } } } });
}

/**
 * D17: a cart still bound to a guest account is handed over to whoever holds the cart cookie next
 * (the guest's session ended, or someone signed in on the same browser). It is unbound and its
 * version bumped, so checkout progress — including the guest's delivery address — is discarded.
 * Guest orders are never moved. Returns the cart as it now is.
 */
export async function findCartFor(actor: Actor, token: string | null) {
  const cart = await findCart(token);
  if (!cart?.userId || (actor.kind === "user" && actor.id === cart.userId)) return cart;
  const owner = await db.user.findUnique({ where: { id: cart.userId }, select: { isAnonymous: true } });
  if (owner?.isAnonymous !== true) return cart;
  await db.cart.updateMany({ where: { id: cart.id, userId: cart.userId }, data: { userId: null, version: { increment: 1 } } });
  return findCart(token);
}

/** Read-only form of findCartFor for pages: true if the cart would be handed over. */
export async function isGuestCartOfSomeoneElse(actor: Actor, cart: { userId: string | null }): Promise<boolean> {
  if (!cart.userId || (actor.kind === "user" && actor.id === cart.userId)) return false;
  return (await db.user.findUnique({ where: { id: cart.userId }, select: { isAnonymous: true } }))?.isAnonymous === true;
}

export async function createCart(userId: string | null): Promise<{ token: string; id: string }> {
  const token = randomBytes(32).toString("base64url");
  const cart = await db.cart.create({ data: { tokenHash: hashCartToken(token), userId } });
  return { token, id: cart.id };
}

/**
 * Sets a line's quantity (0 removes it). Bumps the cart version, which invalidates checkout progress.
 * A variant id is only accepted if an active module understands variants, and every module's
 * validateLine hook can refuse the line (e.g. variant of another product).
 */
/** Per-line limit: 99, or what an active module raises it to (never above MAX_QUANTITY). */
export function lineQuantityLimit(): number {
  return Math.min(MAX_QUANTITY, Math.max(DEFAULT_LINE_QUANTITY, ...HOOKS.map((h) => h.maxLineQuantity ?? 0)));
}

export async function setLine(cartId: string, productId: string, variantId: string | null, quantity: number): Promise<void> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > lineQuantityLimit()) throw badRequest(`Quantity must be between 0 and ${lineQuantityLimit()}.`);
  if (variantId !== null && !HOOKS.some((h) => h.variants)) throw badRequest("This store has no product options.");
  const lineKey = variantId ? `${productId}:${variantId}` : productId;
  await db.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: productId } });
    const buyerId = (await tx.cart.findUnique({ where: { id: cartId }, select: { userId: true } }))?.userId ?? null;
    if (!product || !product.active) throw badRequest("That product is not available.");
    if (quantity === 0) await tx.cartLine.deleteMany({ where: { cartId, lineKey } });
    else {
      for (const h of HOOKS) await h.validateLine?.(tx, { productId, variantId, quantity, buyerId });
      const count = await tx.cartLine.count({ where: { cartId } });
      const exists = await tx.cartLine.findUnique({ where: { cartId_lineKey: { cartId, lineKey } } });
      if (!exists && count >= MAX_CART_LINES) throw badRequest("Your cart is full.");
      await tx.cartLine.upsert({ where: { cartId_lineKey: { cartId, lineKey } }, create: { cartId, productId, variantId, lineKey, quantity }, update: { quantity } });
    }
    await tx.cart.update({ where: { id: cartId }, data: { version: { increment: 1 } } });
  });
}
