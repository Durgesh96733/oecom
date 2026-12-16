import "server-only";
import type { StoreHooks } from "@/lib/hooks";
import { conflict } from "@/lib/http/errors";
import { isApprovedCompanyBuyer, membership } from "./company";
import { storedPo } from "./po";

/**
 * b2b-experience hooks: the "buyer-is-company" fact (approved companies only), company + PO on
 * orders, data export and account deletion rules. Membership is always read fresh.
 */
const hooks: StoreHooks = {
  module: "b2b-experience",

  async buyerFacts(tx, buyerId) {
    return (await isApprovedCompanyBuyer(tx, buyerId)) ? ["buyer-is-company"] : [];
  },

  async onOrderCreated(tx, ctx) {
    if (ctx.actor.kind !== "user") return;
    const m = await membership(ctx.actor.id, tx);
    if (!m || m.company.status !== "approved") return;
    await tx.order.update({ where: { id: ctx.orderId }, data: { companyId: m.companyId, poNumber: storedPo(ctx.stepData) } });
  },

  async exportData(tx, userId) {
    const m = await membership(userId, tx);
    return { company: m ? { name: m.company.name, role: m.role, memberSince: m.createdAt } : null };
  },

  async onAccountDeleted(tx, userId) {
    const m = await membership(userId, tx);
    if (!m) return;
    if (m.role === "admin") {
      const admins = await tx.companyMember.count({ where: { companyId: m.companyId, role: "admin" } });
      const others = await tx.companyMember.count({ where: { companyId: m.companyId, userId: { not: userId } } });
      if (admins === 1 && others > 0) throw conflict("You are your company's only admin. Make another member an admin before deleting your account.", "last_company_admin");
    }
    await tx.companyMember.delete({ where: { id: m.id } });
  },
};

export default hooks;
