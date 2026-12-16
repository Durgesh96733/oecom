import "server-only";
import { createHash } from "node:crypto";
import { db } from "./db";

/**
 * Fixed-window rate limiter backed by the database (rate-limit-auth, rate-limit-sensitive).
 * Works across several server instances that share the database. Keys are hashed, so no IPs or
 * e-mail addresses are stored. A Redis-backed store can replace this behind the same function.
 *
 * Known approximation: two requests that both start a new window at the same instant can each
 * reset the counter to 1. The limit can then be exceeded by at most one request per instance.
 */
export const RATE_CLASSES = {
  auth: { limit: 5, windowMs: 60_000 },
  strict: { limit: 10, windowMs: 60_000 },
  standard: { limit: 60, windowMs: 60_000 },
} as const;
export type RateClass = keyof typeof RATE_CLASSES | "none";

export interface RateResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

const hashKey = (parts: readonly string[]) => createHash("sha256").update(parts.join("\u0000")).digest("base64url");

export async function rateLimit(cls: RateClass, parts: readonly string[], now = Date.now()): Promise<RateResult> {
  if (cls === "none") return { allowed: true, remaining: Number.POSITIVE_INFINITY, retryAfterSec: 0 };
  const { limit, windowMs } = RATE_CLASSES[cls];
  const key = `${cls}:${hashKey(parts)}`;
  const cutoff = new Date(now - windowMs);
  const bumped = await db.rateLimitBucket.updateMany({ where: { key, windowStart: { gt: cutoff } }, data: { count: { increment: 1 } } });
  if (bumped.count === 0) {
    await db.rateLimitBucket.upsert({ where: { key }, create: { key, windowStart: new Date(now), count: 1 }, update: { windowStart: new Date(now), count: 1 } });
  }
  const b = await db.rateLimitBucket.findUnique({ where: { key } });
  const count = b?.count ?? 1;
  const windowEnds = (b?.windowStart.getTime() ?? now) + windowMs;
  return { allowed: count <= limit, remaining: Math.max(0, limit - count), retryAfterSec: Math.max(1, Math.ceil((windowEnds - now) / 1000)) };
}
