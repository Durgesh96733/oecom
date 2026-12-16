import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { processPaymentEvent } from "@/lib/payments/process";
import { assertCan } from "@/lib/policy";

/**
 * Development/test only: simulates a successful hosted payment for the signed-in owner's order.
 * Returns 404 unless APP_ENV is development/test AND PAYMENT_PROVIDER=test (env validation makes
 * the test provider impossible in staging/production).
 */
const Body = z.object({ orderId: z.string().min(1).max(64) }).strict();

export const POST = withRoute({ access: "customer", guests: true, rateLimit: "strict", body: Body }, async ({ actor, body }) => {
  const e = env();
  if (e.PAYMENT_PROVIDER !== "test" || (e.APP_ENV !== "development" && e.APP_ENV !== "test")) throw notFound();
  const order = await db.order.findUnique({ where: { id: body.orderId } });
  if (!order) throw notFound();
  assertCan(actor, "order:pay-simulated", { type: "order", ownerId: order.userId });
  const outcome = await processPaymentEvent("test", {
    id: `test_evt_${randomUUID()}`,
    type: "payment_succeeded",
    orderId: order.id,
    sessionId: order.providerSessionId,
    amountMinor: order.totalMinor,
    currency: order.currency,
  });
  return { outcome };
});
