import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Signed download tokens (signed-expiring-downloads). Payload = grant id, user id, expiry.
 * HMAC-SHA256 with a dedicated secret and a domain-separation prefix; compared in constant time.
 * Tokens carry ids only — never a path.
 */
export const DOWNLOAD_TTL_SECONDS = 15 * 60;
const ID_RE = /^[a-z0-9]{10,40}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}\.[A-Za-z0-9_-]{43}$/;

const mac = (payload: string) => createHmac("sha256", env()["DOWNLOAD_SIGNING_SECRET"] as string).update(`download:v1:${payload}`).digest();

export function signDownload(grantId: string, userId: string, now = Date.now(), ttl = DOWNLOAD_TTL_SECONDS): string {
  const payload = `${grantId}.${userId}.${Math.floor(now / 1000) + ttl}`;
  return `${Buffer.from(payload).toString("base64url")}.${mac(payload).toString("base64url")}`;
}

export type VerifyResult = { ok: true; grantId: string; userId: string } | { ok: false; reason: "invalid" | "expired" };

export function verifyDownload(token: string, now = Date.now()): VerifyResult {
  if (!TOKEN_RE.test(token)) return { ok: false, reason: "invalid" };
  const [p64 = "", sig64 = ""] = token.split(".");
  // Only the canonical encoding is valid: base64url has spare bits, so other spellings would decode
  // to the same bytes (red-team RT-28). Re-encoding must give back exactly what was sent.
  const payloadBytes = Buffer.from(p64, "base64url");
  if (payloadBytes.toString("base64url") !== p64 || Buffer.from(sig64, "base64url").toString("base64url") !== sig64) return { ok: false, reason: "invalid" };
  const payload = payloadBytes.toString("utf8");
  const expected = mac(payload);
  const given = Buffer.from(sig64, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: "invalid" };
  const [grantId = "", userId = "", exp = ""] = payload.split(".");
  if (!ID_RE.test(grantId) || !/^[A-Za-z0-9_-]{10,64}$/.test(userId) || !/^\d{9,11}$/.test(exp)) return { ok: false, reason: "invalid" };
  if (Number(exp) * 1000 < now) return { ok: false, reason: "expired" };
  return { ok: true, grantId, userId };
}
