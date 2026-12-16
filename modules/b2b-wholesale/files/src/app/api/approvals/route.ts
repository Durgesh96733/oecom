import { z } from "zod";
import { audit } from "@/lib/audit";
import { readCartToken } from "@/lib/cart";
import { checkoutReady } from "@/lib/checkout/engine";
import { db } from "@/lib/db";
import { conflict, forbidden } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { priceCart } from "@/lib/pricing";
import { requireMember } from "@/modules/b2b-experience/company";
import { describeStepData, stepDataHash } from "@/modules/b2b-wholesale/snapshots";
import { MAX_OPEN_PER_COMPANY, REQUIRE_APPROVAL } from "@/modules/b2b-wholesale/tiers";

/**
 * A buyer asks for approval of their completed checkout (B2B-04). The snapshot is bound to the
 * cart id, cart version, server-priced total and checkout details: any change needs a new approval.
 */
export const POST = withRoute({ access: "verified-customer", rateLimit: "strict", body: z.object({}).strict() }, async ({ req, actor, ip }) => {
  if (!REQUIRE_APPROVAL) throw forbidden();
  const m = await requireMember(actor, { roles: ["buyer"], approved: true });
  const { cart, progress } = await checkoutReady(actor, readCartToken(req.headers));
  const priced = await priceCart(cart.id, undefined, progress.data);
  if (priced.totalMinor <= m.company.approvalLimitMinor) throw conflict("This order is within your limit; no approval is needed.", "approval_not_needed");
  const existing = await db.approval.findUnique({ where: { cartId_cartVersion: { cartId: cart.id, cartVersion: cart.version } } });
  if (existing && existing.stepDataHash !== stepDataHash(progress.data)) {
    // Same cart, different checkout details: the earlier decision no longer applies; ask again.
    await db.approval.delete({ where: { id: existing.id } });
  } else if (existing) {
    if (existing.status === "rejected") throw conflict("This order was not approved. Change your cart to ask again.", "approval_rejected");
    return { approval: { id: existing.id, status: existing.status } };
  }
  if ((await db.approval.count({ where: { companyId: m.companyId, status: "pending" } })) >= MAX_OPEN_PER_COMPANY) throw conflict("Your company has too many open approval requests.", "too_many_open");
  const lines = priced.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, name: l.name, variantName: l.variantName, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor }));
  const a = await db.$transaction(async (tx) => {
    const created = await tx.approval.create({ data: { companyId: m.companyId, requestedById: m.userId, cartId: cart.id, cartVersion: cart.version, totalMinor: priced.totalMinor, currency: priced.currency, stepDataHash: stepDataHash(progress.data), linesJson: JSON.stringify({ lines, details: describeStepData(progress.data) }) } });
    await audit({ actor, action: "module.b2b-wholesale.approval_requested", target: `approval:${created.id}`, detail: { total: priced.totalMinor, currency: priced.currency }, ip }, tx);
    return created;
  });
  return { approval: { id: a.id, status: a.status } };
});
