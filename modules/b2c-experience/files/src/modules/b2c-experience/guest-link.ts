import "server-only";
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Signed, expiring link to a guest's order (D17): `/order-status/<id>?t=<expiry>.<mac>`.
 * HMAC-SHA256 with a key derived from AUTH_SECRET for this purpose only. The page it opens shows
 * status, items and totals — no address, no e-mail.
 */
export const GUEST_LINK_DAYS = 30;
const key = () => Buffer.from(hkdfSync("sha256", env().AUTH_SECRET, "", "oecom/b2c-experience/guest-order-link/v1", 32));
const mac = (orderId: string, exp: number) => createHmac("sha256", key()).update(`${orderId}.${exp}`).digest("base64url");

export function guestOrderToken(orderId: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + GUEST_LINK_DAYS * 86_400;
  return `${exp}.${mac(orderId, exp)}`;
}

export function verifyGuestOrderToken(orderId: string, token: string, now = Date.now()): boolean {
  const m = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token);
  const [, expText, sig] = m ?? [];
  if (!expText || !sig) return false;
  const exp = Number(expText);
  if (exp * 1000 < now) return false;
  const want = Buffer.from(mac(orderId, exp));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
