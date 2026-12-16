import CompanyForms from "@/components/client/CompanyForms";
import { SETTINGS } from "@/generated/settings";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { STORE_CURRENCY } from "@/lib/store";
import { membership } from "@/modules/b2b-experience/company";

const STATUS: Record<string, string> = { pending: "Waiting for the store to approve your company", approved: "Approved", suspended: "Suspended" };

/** The viewer's company. Re-checks the viewer owns the account; members listed only within the viewer's company. */
export default async function AccountCompany({ userId }: { userId: string }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.id !== userId) return null;
  const m = await membership(actor.id);
  if (!m) {
    return (
      <section>
        <h2 className="mb-4 text-lg font-medium">Business account</h2>
        <p className="mb-3 text-sm text-muted">Buying for a company? Create a company account. The store approves it before business prices apply.</p>
        <CompanyForms mode="create" />
      </section>
    );
  }
  const isAdmin = m.role === "admin";
  const members = isAdmin ? await db.companyMember.findMany({ where: { companyId: m.companyId }, include: { user: { select: { name: true, email: true } } }, orderBy: { createdAt: "asc" } }) : [];
  return (
    <section>
      <h2 className="mb-4 text-lg font-medium">Company: {m.company.name}</h2>
      <p className="text-sm">Status: {STATUS[m.company.status] ?? m.company.status} · Your role: {m.role}</p>
      <p className="text-sm text-muted">Orders by buyers above {formatMoney(m.company.approvalLimitMinor, STORE_CURRENCY)} need approval.</p>
      {isAdmin && (
        <div className="mt-4 flex flex-col gap-4">
          <ul className="divide-y divide-line rounded-card border border-line bg-surface text-sm">
            {members.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <span>{x.user.name} — {x.user.email} — {x.role}</span>
                {x.userId !== actor.id && <CompanyForms mode="member" memberId={x.id} role={x.role} />}
              </li>
            ))}
          </ul>
          {m.company.status === "approved" && SETTINGS["multiUserCompanies"] !== false && <CompanyForms mode="invite" />}
          <CompanyForms mode="limit" limitMinor={m.company.approvalLimitMinor} currency={STORE_CURRENCY} />
        </div>
      )}
    </section>
  );
}
