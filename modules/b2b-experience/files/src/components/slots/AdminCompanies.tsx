import ApproveCompany from "@/components/client/ApproveCompany";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** Companies waiting for approval. Re-checks admin access itself (defence in depth). */
export default async function AdminCompanies() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const pending = await db.company.findMany({ where: { status: "pending" }, include: { members: { where: { role: "admin" }, include: { user: { select: { email: true } } } } }, orderBy: { createdAt: "asc" }, take: 25 });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Companies to approve</h2>
      {pending.length === 0 ? <p className="mt-3 text-sm text-muted">None waiting.</p> : (
        <ul className="mt-3 divide-y divide-line text-sm">
          {pending.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span>{c.name}{c.taxId ? ` · Tax ID ${c.taxId}` : ""} · {c.members.map((x) => x.user.email).join(", ")}</span>
              <ApproveCompany id={c.id} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
