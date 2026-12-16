import WishlistButton from "@/components/client/WishlistButton";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";

/** "Save to wishlist" on the product page, for signed-in customers (not guests). */
export default async function Wishlist({ product }: { product: { id: string } }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.guest) return null;
  const saved = await db.wishlistItem.findUnique({ where: { userId_productId: { userId: actor.id, productId: product.id } }, select: { id: true } });
  return <WishlistButton productId={product.id} saved={!!saved} />;
}
