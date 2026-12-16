import { z } from "zod";
import { db } from "@/lib/db";
import { conflict, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { IllegalTransitionError, transitionOrder } from "@/lib/orders";
import { assertCan } from "@/lib/policy";

/**
 * Admin fulfilment: records a shipment and moves the order paid -> fulfilled, in one transaction
 * with an audit entry (written by the state machine). Requires role=admin AND two-factor authentication (route access "admin").
 */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const Body = z
  .object({
    carrier: z.string().regex(/^[A-Za-z0-9 .&-]{2,40}$/, "carrier name is not valid"),
    trackingNumber: z.string().regex(/^[A-Za-z0-9-]{4,40}$/, "tracking number is not valid"),
  })
  .strict();

export const POST = withRoute({ access: "admin", rateLimit: "strict", params: Params, body: Body }, async ({ actor, params, body }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const order = await db.order.findUnique({ where: { id: params.id } });
  if (!order) throw notFound();
  try {
    await db.$transaction(async (tx) => {
      // Pay-later orders (cash on delivery) ship before payment: confirmed_unpaid -> shipped_unpaid (D16).
      await transitionOrder(tx, order, order.status === "confirmed_unpaid" ? "shipped_unpaid" : "fulfilled", actor, `shipped via ${body.carrier}`);
      await tx.shipment.create({ data: { orderId: order.id, carrier: body.carrier, trackingNumber: body.trackingNumber } });
    });
  } catch (e) {
    if (e instanceof IllegalTransitionError) throw conflict("Only paid or confirmed pay-later orders can be shipped.", "not_paid");
    throw e;
  }
  return { shipped: true };
});
