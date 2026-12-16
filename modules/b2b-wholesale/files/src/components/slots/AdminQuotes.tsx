import OfferForm from "@/components/client/OfferForm";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { describeStepData, parseLines, parseStepData } from "@/modules/b2b-wholesale/snapshots";

const details = (json: string) => {
  try {
    return describeStepData(parseStepData(json));
  } catch {
    return [];
  }
};

/** Quote requests to price. Re-checks admin access itself (defence in depth). */
export default async function AdminQuotes() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const quotes = await db.quote.findMany({ where: { status: "requested" }, orderBy: { createdAt: "asc" }, take: 20 });
  const companies = await db.company.findMany({ where: { id: { in: quotes.map((q) => q.companyId) } }, select: { id: true, name: true } });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Quote requests</h2>
      {quotes.length === 0 ? <p className="mt-3 text-sm text-muted">None waiting.</p> : (
        <ul className="mt-3 divide-y divide-line text-sm">
          {quotes.map((q) => {
            const lines = parseLines(q.linesJson);
            return (
              <li key={q.id} className="flex flex-col gap-2 py-3">
                <span className="font-medium">{companies.find((c) => c.id === q.companyId)?.name ?? "Company"} · {q.createdAt.toISOString().slice(0, 10)}</span>
              {details(q.stepDataJson).length > 0 && <span className="text-muted">{details(q.stepDataJson).join(" · ")}</span>}
                <OfferForm id={q.id} currency={q.currency} lines={lines.map((l) => ({ label: `${l.quantity} × ${l.name} (list ${formatMoney(l.unitPriceMinor, q.currency)})`, listMinor: l.unitPriceMinor }))} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
