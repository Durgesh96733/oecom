import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { processPaymentEvent } from "@/lib/payments/process";
import { paymentProvider } from "@/lib/payments/provider";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/http/security";

/**
 * Payment webhooks. Not a browser endpoint: no session, no CSRF check. Trust comes only from the
 * provider signature over the raw body with a timestamp tolerance (webhook-signature-verify,
 * webhook-replay-window); then the event must match the stored order (webhook-amount-match) and
 * is applied once (webhook-idempotency).
 */
const MAX_BODY = 256 * 1024;
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function POST(req: Request) {
  const rl = await rateLimit("standard", ["webhook", clientIp(req, env().TRUST_PROXY)]);
  if (!rl.allowed) return reply(429, { error: "rate limited" });
  const provider = paymentProvider();
  if (provider.name === "test") return reply(404, { error: "not found" });
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) return reply(413, { error: "too large" });
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BODY) return reply(413, { error: "too large" });

  let event;
  try {
    event = provider.verifyWebhook(raw, req.headers);
  } catch {
    log.warn("webhook signature rejected");
    return reply(400, { error: "invalid signature" });
  }
  try {
    const outcome = await processPaymentEvent(provider.name, event);
    log.info("webhook processed", { eventId: event.id, outcome });
    return reply(200, { received: true });
  } catch {
    return reply(500, { error: "processing failed" });
  }
}
