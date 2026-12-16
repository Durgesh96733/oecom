import B2bCheckoutActions from "@/components/client/B2bCheckoutActions";
import { findCart } from "@/lib/cart";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import type { PricedCart } from "@/lib/pricing";
import { membership } from "@/modules/b2b-experience/company";
import { REQUIRE_APPROVAL } from "@/modules/b2b-wholesale/tiers";

/**
 * On a completed checkout, company members can request a quote instead of paying, and buyers above
 * their company's limit see the approval state. The server enforces both (see beforePlaceOrder).
 */
export default async function CheckoutB2bActions({ ready, cart }: { ready: boolean; cart: PricedCart }) {
  const { actor, cartToken } = await pageContext();
  if (!ready || actor.kind !== "user") return null;
  const m = await membership(actor.id);
  if (!m || m.company.status !== "approved") return null;
  const needsApproval = REQUIRE_APPROVAL && m.role === "buyer" && cart.totalMinor > m.company.approvalLimitMinor;
  let approval: string | null = null;
  if (needsApproval) {
    const c = await findCart(cartToken);
    const a = c ? await db.approval.findUnique({ where: { cartId_cartVersion: { cartId: c.id, cartVersion: c.version } } }) : null;
    approval = a?.status ?? null;
  }
  return (
    <section className="rounded-card border border-line p-4 text-sm">
      {needsApproval && (
        <p className="mb-2">
          This order ({formatMoney(cart.totalMinor, cart.currency)}) is above your company's limit of {formatMoney(m.company.approvalLimitMinor, cart.currency)}.{" "}
          {approval === "approved" ? "It is approved — you can pay now." : approval === "pending" ? "Waiting for approval." : approval === "rejected" ? "It was not approved." : "Ask an approver to approve it."}
        </p>
      )}
      <B2bCheckoutActions canRequestApproval={needsApproval && approval === null} />
    </section>
  );
}
