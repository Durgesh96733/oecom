import ProductReviewForm from "@/components/client/ProductReviewForm";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { REVIEW_MODERATION } from "@/modules/b2c-experience/settings";

/**
 * Published reviews (B2C-03): every field is rendered as text by React (escaped). The form is
 * shown only to verified customers who bought the product and have not reviewed it yet; the
 * server checks all of that again.
 */
export default async function Reviews({ product }: { product: { id: string } }) {
  const { actor } = await pageContext();
  const [reviews, stats] = await Promise.all([
    db.review.findMany({ where: { productId: product.id, status: "published" }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.review.aggregate({ where: { productId: product.id, status: "published" }, _avg: { rating: true }, _count: true }),
  ]);
  let canReview = false;
  if (actor.kind === "user" && actor.emailVerified && !actor.guest) {
    const [bought, mine] = await Promise.all([
      db.orderLine.findFirst({ where: { productId: product.id, order: { userId: actor.id, status: { in: ["paid", "fulfilled"] } } }, select: { id: true } }),
      db.review.findUnique({ where: { productId_userId: { productId: product.id, userId: actor.id } }, select: { id: true } }),
    ]);
    canReview = !!bought && !mine;
  }
  return (
    <section className="flex flex-col gap-4" aria-labelledby="reviews">
      <h2 id="reviews" className="font-display text-xl">
        Reviews{stats._count > 0 ? ` · ${(stats._avg.rating ?? 0).toFixed(1)} ★ (${stats._count})` : ""}
      </h2>
      {reviews.length === 0 && <p className="text-sm text-muted">No reviews yet.</p>}
      <ul className="flex flex-col gap-4">
        {reviews.map((r) => (
          <li key={r.id} className="border-b border-line pb-3">
            <p className="text-sm"><span aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span> <strong>{r.title}</strong></p>
            <p className="mt-1 whitespace-pre-line text-sm">{r.body}</p>
            <p className="mt-1 text-xs text-muted">{r.author} · {r.createdAt.toISOString().slice(0, 10)}</p>
          </li>
        ))}
      </ul>
      {canReview && <ProductReviewForm productId={product.id} moderated={REVIEW_MODERATION === "pre"} />}
    </section>
  );
}
