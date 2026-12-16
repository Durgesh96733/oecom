import type { ReactNode } from "react";
import AddToCart from "@/components/client/AddToCart";
import { formatMoney } from "@/lib/money";

/** `purchase` replaces the default add-to-cart control (e.g. a variant picker from physical-goods). */
export default function BuyBox({ product, purchase }: { product: { id: string; name: string; description: string; priceMinor: number; currency: string; stock: number | null }; purchase?: ReactNode }) {
  const soldOut = product.stock !== null && product.stock <= 0;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-display text-3xl">{product.name}</h1>
      <p className="text-2xl">{formatMoney(product.priceMinor, product.currency)}</p>
      <p className="whitespace-pre-line text-muted">{product.description}</p>
      {purchase ?? <AddToCart productId={product.id} disabled={soldOut} />}
    </div>
  );
}
