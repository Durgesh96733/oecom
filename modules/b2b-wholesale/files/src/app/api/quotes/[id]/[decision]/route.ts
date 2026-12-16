import { z } from "zod";
import { audit } from "@/lib/audit";
import { createOrderInTx, startPayment } from "@/lib/checkout/engine";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { conflict, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { isAllowedPaymentRedirect } from "@/lib/payments/provider";
import { requireMember } from "@/modules/b2b-experience/company";
import { pricedFromOffer } from "@/modules/b2b-wholesale/quotes";
import { parseStepData } from "@/modules/b2b-wholesale/snapshots";

/**
 * Accept or decline an offered quote (B2B-02): approver or admin of the SAME company (404
 * otherwise). Accepting is a compare-and-set offered → accepted inside the same transaction that
 * creates the order from the stored offer (stock reserved, module hooks run), then opens the
 * hosted payment. Nothing about prices is read from the request.
 */
const Params = z.object({ id: z.string().min(1).max(64), decision: z.enum(["accept", "decline"]) }).strict();

export const POST = withRoute({ access: "verified-customer", rateLimit: "strict", params: Params, body: z.object({}).strict() }, async ({ actor, params, ip }) => {
  const m = await requireMember(actor, { roles: ["approver", "admin"], approved: true });
  if (actor.kind !== "user") throw new Error("unreachable");
  const q = await db.quote.findUnique({ where: { id: params.id } });
  if (!q || q.companyId !== m.companyId) throw notFound();

  if (params.decision === "decline") {
    await db.$transaction(async (tx) => {
      const r = await tx.quote.updateMany({ where: { id: q.id, status: { in: ["requested", "offered"] } }, data: { status: "declined", decidedById: m.userId } });
      if (r.count !== 1) throw conflict("This quote can no longer be declined.", "quote_closed");
      await audit({ actor, action: "module.b2b-wholesale.quote_declined", target: `quote:${q.id}`, ip }, tx);
    });
    return { status: "declined" };
  }

  // Already accepted: re-open the payment of its order if it is still waiting.
  if (q.status === "accepted" && q.orderId) {
    const order = await db.order.findUnique({ where: { id: q.orderId }, include: { lines: true } });
    if (!order || order.status !== "pending_payment" || order.expiresAt < new Date()) throw conflict("This quote's order is closed. Please request a new quote.", "quote_closed");
    const again = await startPayment(order, "/account");
    if (!isAllowedPaymentRedirect(again.redirectUrl, env().APP_URL)) throw new Error("unexpected payment redirect");
    return again;
  }
  if (q.status !== "offered" || !q.validUntil || q.validUntil < new Date()) throw conflict("This quote cannot be accepted (not offered, or the offer expired).", "quote_not_acceptable");

  const priced = pricedFromOffer(q);
  const stepData = parseStepData(q.stepDataJson);
  const order = await db.$transaction(async (tx) => {
    const r = await tx.quote.updateMany({ where: { id: q.id, status: "offered" }, data: { status: "accepted", decidedById: m.userId } });
    if (r.count !== 1) throw conflict("This quote was already decided.", "quote_closed");
    for (const l of priced.lines) {
      const p = await tx.product.findUnique({ where: { id: l.productId }, select: { active: true } });
      if (!p?.active) throw conflict(`"${l.name}" is no longer available. Please request a new quote.`, "inactive_product");
    }
    const created = await createOrderInTx(tx, { actor, idempotencyKey: `quote:${q.id}`, priced, stepData, ip });
    await tx.quote.update({ where: { id: q.id }, data: { orderId: created.id } });
    await audit({ actor, action: "module.b2b-wholesale.quote_accepted", target: `quote:${q.id}`, detail: { order: created.id, total: created.totalMinor, currency: created.currency }, ip }, tx);
    return created;
  });
  const result = await startPayment(order, "/account");
  if (!isAllowedPaymentRedirect(result.redirectUrl, env().APP_URL)) throw new Error("unexpected payment redirect");
  return result;
});
