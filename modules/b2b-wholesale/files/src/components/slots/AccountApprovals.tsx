import DecisionButtons from "@/components/client/DecisionButtons";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { membership } from "@/modules/b2b-experience/company";
import { parseApprovalSnapshot } from "@/modules/b2b-wholesale/snapshots";

const snap = (json: string) => {
  try {
    return parseApprovalSnapshot(json);
  } catch {
    return { lines: [], details: [] };
  }
};

/** Approvers see their company's pending requests (not their own); buyers see their own. Company-scoped. */
export default async function AccountApprovals({ userId }: { userId: string }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.id !== userId) return null;
  const m = await membership(actor.id);
  if (!m || m.company.status !== "approved") return null;
  const approver = m.role === "approver" || m.role === "admin";
  const list = await db.approval.findMany({
    where: approver ? { companyId: m.companyId, status: "pending", requestedById: { not: actor.id } } : { companyId: m.companyId, requestedById: actor.id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  if (list.length === 0) return null;
  return (
    <section>
      <h2 className="mb-4 text-lg font-medium">{approver ? "Orders waiting for your approval" : "Your approval requests"}</h2>
      <ul className="divide-y divide-line rounded-card border border-line bg-surface text-sm">
        {list.map((a) => (
          <li key={a.id} className="flex flex-col gap-2 p-4">
            <span>{formatMoney(a.totalMinor, a.currency)} · {a.status} · {a.createdAt.toISOString().slice(0, 10)}</span>
            <span className="text-muted">{snap(a.linesJson).lines.map((l) => `${l.quantity} × ${l.name}`).join(", ")}</span>
            {snap(a.linesJson).details.length > 0 && <span className="text-muted">{snap(a.linesJson).details.join(" · ")}</span>}
            {approver && a.status === "pending" && <DecisionButtons kind="approvals" id={a.id} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
