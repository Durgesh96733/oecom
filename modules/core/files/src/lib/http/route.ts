import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { env } from "../env";
import { log } from "../log";
import { rateLimit, type RateClass } from "../rate-limit";
import { getActor, type Actor } from "../session";
import { AppError, badRequest, forbidden, tooMany, unauthorized } from "./errors";
import { clientIp, isSameOriginRequest } from "./security";

/**
 * The ONLY way to write an API route handler in this app. Every handler declares:
 *  - access: who may call it at all (deny-by-default; object-level checks happen in the handler
 *    through policy.assertCan with the loaded object)
 *  - rateLimit class (required for state-changing methods)
 *  - body / params schemas: zod, strict (unknown fields rejected — no mass assignment)
 * and gets: CSRF origin check on unsafe methods, a 64 KiB body cap, JSON parsing that refuses
 * prototype keys, generic error responses with a request id, and structured logging.
 */
export type Access = "public" | "customer" | "verified-customer" | "admin";

export interface RouteContext<B, P> {
  req: Request;
  actor: Actor;
  body: B;
  params: P;
  ip: string;
  requestId: string;
}

interface Options<B extends z.ZodType | undefined, P extends z.ZodType | undefined> {
  access: Access;
  rateLimit: RateClass;
  body?: B;
  params?: P;
  maxBodyBytes?: number;
  /** D17: let guest (checkout-only) accounts call this non-public route. Default: refused. */
  guests?: boolean;
}

type Out<T> = T extends z.ZodType ? z.output<T> : undefined;
type NextCtx = { params: Promise<Record<string, string | string[]>> };

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new AppError(413, "Request is too large.", "too_large");
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.toLowerCase().startsWith("application/json")) throw new AppError(415, "Send JSON.", "unsupported_media_type");
  const text = await req.text();
  if (Buffer.byteLength(text) > maxBytes) throw new AppError(413, "Request is too large.", "too_large");
  try {
    return JSON.parse(text, (k, v: unknown) => {
      if (FORBIDDEN_KEYS.has(k)) throw new AppError(400, "The request is not valid.", "bad_request");
      return v;
    });
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw badRequest();
  }
}

function json(status: number, body: unknown, requestId: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-request-id": requestId, ...extra },
  });
}

export function withRoute<B extends z.ZodType | undefined = undefined, P extends z.ZodType | undefined = undefined>(
  opts: Options<B, P>,
  handler: (ctx: RouteContext<Out<B>, Out<P>>) => Promise<Response | Record<string, unknown>>,
) {
  return async (req: Request, nextCtx?: NextCtx): Promise<Response> => {
    const requestId = randomUUID();
    try {
      const e = env();
      const method = req.method.toUpperCase();
      const unsafe = method !== "GET" && method !== "HEAD";
      if (unsafe && opts.rateLimit === "none") throw new AppError(500, "Server misconfiguration.", "no_rate_limit");
      if (!isSameOriginRequest(req, e.APP_URL)) throw forbidden();

      const ip = clientIp(req, e.TRUST_PROXY);
      const actor = await getActor(req.headers);
      const path = new URL(req.url).pathname;
      const rl = await rateLimit(opts.rateLimit, [path, method, actor.kind === "user" ? `u:${actor.id}` : `ip:${ip}`]);
      if (!rl.allowed) throw tooMany(rl.retryAfterSec);

      if (opts.access !== "public") {
        if (actor.kind !== "user") throw unauthorized();
        if (actor.guest && opts.guests !== true) throw forbidden();
        if (opts.access === "verified-customer" && !actor.emailVerified) throw forbidden();
        if (opts.access === "admin" && !(actor.role === "admin" && actor.mfa)) throw forbidden();
      }

      const params = opts.params ? opts.params.parse(nextCtx ? await nextCtx.params : {}) : undefined;
      const body = opts.body ? opts.body.parse(await readJsonBody(req, opts.maxBodyBytes ?? 64 * 1024)) : undefined;

      const result = await handler({ req, actor, body: body as Out<B>, params: params as Out<P>, ip, requestId });
      return result instanceof Response ? result : json(200, result, requestId);
    } catch (err) {
      if (err instanceof AppError) {
        const extra: Record<string, string> = err.status === 429 ? { "retry-after": err.publicMessage.replace(/\D+/g, "") || "60" } : {};
        return json(err.status, { error: err.publicMessage, code: err.code, requestId }, requestId, extra);
      }
      if (err instanceof z.ZodError) return json(400, { error: "The request is not valid.", code: "invalid", requestId }, requestId);
      log.error("unhandled route error", { requestId, path: new URL(req.url).pathname, err });
      return json(500, { error: "Something went wrong.", code: "internal", requestId }, requestId);
    }
  };
}
