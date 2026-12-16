import "server-only";
import type { StoreHooks } from "@/lib/hooks";
import { conflict } from "@/lib/http/errors";
import { isApprovedCompanyBuyer, membership } from "@/modules/b2b-experience/company";
import { stepDataHash } from "./snapshots";
import { NET_TERMS_DAYS, REQUIRE_APPROVAL, tierPrice } from "./tiers";

/**
 * b2b-wholesale hooks:
 * - larger line quantities (10,000)
 * - tier prices for members of APPROVED companies, at or above the MOQ; core only accepts a lower
 *   price and runs this after every other pricing rule (so option checks still apply)
 * - buyers' orders above the company limit need an approval for this exact cart version, total
 *   and checkout details (address, PO… — RT-27)
 */
const hooks: StoreHooks = {
  module: "b2b-wholesale",
  maxLineQuantity: 10_000,

  async adjustLine(tx, line, resolved) {
    // Tiers are per product: lines for a product option keep the option's price.
    if (!line.buyerId || line.variantId || !resolved.active) return resolved;
    if (!(await isApprovedCompanyBuyer(tx, line.buyerId))) return resolved;
    const tier = await tierPrice(tx, line.productId, line.quantity);
    return tier === null ? resolved : { ...resolved, unitPriceMinor: tier };
  },

  // Net terms (D16): approved companies only, within the credit limit set by the store admin.
  ...(NET_TERMS_DAYS
    ? {
        offlinePayment: {
          method: "invoice",
          label: `Pay by invoice (net ${NET_TERMS_DAYS} days)`,
          description: `Your company is invoiced; payment is due within ${NET_TERMS_DAYS} days.`,
          dueDays: NET_TERMS_DAYS,
          async eligible(tx, { actor, priced }) {
            const m = await membership(actor.id, tx);
            if (!m || m.company.status !== "approved") return "Payment terms are only for approved business accounts.";
            // Lock the company row so two buyers ordering at once cannot both use the same credit.
            const locked = await tx.company.update({ where: { id: m.companyId }, data: { creditLimitMinor: { increment: 0 } }, select: { creditLimitMinor: true } });
            const open = await tx.order.aggregate({ where: { companyId: m.companyId, paymentProvider: "invoice", status: { in: ["confirmed_unpaid", "shipped_unpaid"] } }, _sum: { totalMinor: true } });
            const outstanding = open._sum.totalMinor ?? 0;
            if (outstanding + priced.totalMinor > locked.creditLimitMinor) return "This order is above your company's available credit.";
            return null;
          },
        } satisfies NonNullable<StoreHooks["offlinePayment"]>,
      }
    : {}),

  async beforePlaceOrder(tx, { cartId, cartVersion, actor, priced, stepData }) {
    if (!REQUIRE_APPROVAL) return;
    const m = await membership(actor.id, tx);
    if (!m || m.company.status !== "approved" || m.role !== "buyer") return;
    if (priced.totalMinor <= m.company.approvalLimitMinor) return;
    const approval = await tx.approval.findUnique({ where: { cartId_cartVersion: { cartId, cartVersion } } });
    const ok = approval && approval.status === "approved" && approval.companyId === m.companyId && approval.requestedById === actor.id && approval.totalMinor === priced.totalMinor && approval.currency === priced.currency && approval.stepDataHash === stepDataHash(stepData);
    if (!ok) throw conflict("This order is above your company's limit and needs approval first.", "approval_required");
  },
};

export default hooks;
