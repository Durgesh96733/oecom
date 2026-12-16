import Link from "next/link";
import RemoveButton from "@/components/client/RemoveButton";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";

/** The caller's own wishlist (B2C-04): loaded by the session's user id, never by a parameter. */
export default async function AccountWishlist() {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.guest) return null;
  const items = await db.wishlistItem.findMany({ where: { userId: actor.id }, orderBy: { createdAt: "desc" }, take: 200 });
  const products = await db.product.findMany({ where: { id: { in: items.map((i) => i.productId) } }, select: { id: true, slug: true, name: true, priceMinor: true, currency: true, active: true } });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Wishlist</h2>
      {items.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing saved yet.</p> : (
        <ul className="mt-3 divide-y divide-line text-sm">
          {items.map((i) => {
            const p = products.find((x) => x.id === i.productId);
            return (
              <li key={i.id} className="flex items-center justify-between gap-3 py-2">
                {p?.active ? <Link className="underline" href={`/products/${p.slug}`}>{p.name}</Link> : <span>{p?.name ?? "Product"} (no longer available)</span>}
                <span className="flex items-center gap-3">{p && formatMoney(p.priceMinor, p.currency)}<RemoveButton url={`/api/wishlist/${encodeURIComponent(i.id)}`} label="Remove" /></span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
