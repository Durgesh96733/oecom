import CreditForm from "@/components/client/CreditForm";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { STORE_CURRENCY } from "@/lib/store";
import { NET_TERMS_DAYS } from "@/modules/b2b-wholesale/tiers";

/** Credit limits and outstanding invoices of approved companies. Re-checks admin access itself. */
export default async function AdminCompanyCredit() {
  const { actor } = await pageContext();
  if (!NET_TERMS_DAYS || !authorize(actor, "admin:access", { type: "admin" })) return null;
  const companies = await db.company.findMany({ where: { status: "approved" }, orderBy: { name: "asc" }, take: 50 });
  const open = await db.order.groupBy({ by: ["companyId"], where: { paymentProvider: "invoice", status: { in: ["confirmed_unpaid", "shipped_unpaid"] } }, _sum: { totalMinor: true } });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Company credit (net {NET_TERMS_DAYS})</h2>
      <ul className="mt-3 divide-y divide-line text-sm">
        {companies.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>{c.name} · outstanding {formatMoney(open.find((o) => o.companyId === c.id)?._sum.totalMinor ?? 0, STORE_CURRENCY)} of {formatMoney(c.creditLimitMinor, STORE_CURRENCY)}</span>
            <CreditForm companyId={c.id} currency={STORE_CURRENCY} limitMinor={c.creditLimitMinor} />
          </li>
        ))}
      </ul>
    </section>
  );
}
