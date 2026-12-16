import AddToCart from "@/components/client/AddToCart";
import VariantAddToCart from "@/components/client/VariantAddToCart";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";

/** Replaces the default add-to-cart on product pages when the product has options. */
export default async function VariantPicker({ product }: { product: { id: string; priceMinor: number; currency: string; stock: number | null } }) {
  const variants = await db.variant.findMany({ where: { productId: product.id, active: true }, orderBy: { sku: "asc" } });
  if (variants.length === 0) return <AddToCart productId={product.id} disabled={product.stock !== null && product.stock <= 0} />;
  return (
    <VariantAddToCart
      productId={product.id}
      variants={variants.map((v) => ({ id: v.id, name: v.name, priceLabel: formatMoney(v.priceMinor ?? product.priceMinor, product.currency), available: v.stock === null || v.stock > 0 }))}
    />
  );
}
