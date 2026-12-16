import ModerateReview from "@/components/client/ModerateReview";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** Reviews waiting for approval, and the latest published ones (to hide). Re-checks admin access itself. */
export default async function AdminReviews() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const reviews = await db.review.findMany({ where: { status: { in: ["pending", "published"] } }, orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 30 });
  const names = await db.product.findMany({ where: { id: { in: reviews.map((r) => r.productId) } }, select: { id: true, name: true } });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Reviews</h2>
      {reviews.length === 0 ? <p className="mt-2 text-sm text-muted">No reviews.</p> : (
        <ul className="mt-3 divide-y divide-line text-sm">
          {reviews.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="max-w-xl">
                <p>{names.find((n) => n.id === r.productId)?.name} · {r.rating}★ · <strong>{r.title}</strong> · {r.status}</p>
                <p className="mt-1 whitespace-pre-line text-muted">{r.body}</p>
              </div>
              <ModerateReview id={r.id} status={r.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
