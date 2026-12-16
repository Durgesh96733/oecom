import DecisionButtons from "@/components/client/DecisionButtons";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { membership } from "@/modules/b2b-experience/company";
import { describeStepData, parseLines, parseStepData, parseOffer } from "@/modules/b2b-wholesale/snapshots";

const details = (json: string) => {
  try {
    return describeStepData(parseStepData(json));
  } catch {
    return [];
  }
};

/** The company's quotes; approvers/admins can accept or decline offers. Company-scoped. */
export default async function AccountQuotes({ userId }: { userId: string }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.id !== userId) return null;
  const m = await membership(actor.id);
  if (!m || m.company.status !== "approved") return null;
  const quotes = await db.quote.findMany({ where: { companyId: m.companyId }, orderBy: { createdAt: "desc" }, take: 20 });
  if (quotes.length === 0) return null;
  const canDecide = m.role === "approver" || m.role === "admin";
  return (
    <section>
      <h2 className="mb-4 text-lg font-medium">Quotes</h2>
      <ul className="divide-y divide-line rounded-card border border-line bg-surface text-sm">
        {quotes.map((q) => {
          const lines = parseLines(q.linesJson);
          const offer = parseOffer(q.offerJson);
          const expired = q.status === "offered" && q.validUntil !== null && q.validUntil < new Date();
          return (
            <li key={q.id} className="flex flex-col gap-2 p-4">
              <span>{q.createdAt.toISOString().slice(0, 10)} · {expired ? "offer expired" : q.status}{q.totalMinor !== null ? ` · ${formatMoney(q.totalMinor, q.currency)}` : ""}{q.validUntil && q.status === "offered" ? ` · valid until ${q.validUntil.toISOString().slice(0, 10)}` : ""}</span>
              <span className="text-muted">{lines.map((l, i) => `${l.quantity} × ${l.name}${offer ? ` @ ${formatMoney(offer[i] ?? 0, q.currency)}` : ""}`).join(", ")}</span>
              {details(q.stepDataJson).length > 0 && <span className="text-muted">{details(q.stepDataJson).join(" · ")}</span>}
              {canDecide && ((q.status === "offered" && !expired) || q.status === "requested") && <DecisionButtons kind="quotes" id={q.id} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
