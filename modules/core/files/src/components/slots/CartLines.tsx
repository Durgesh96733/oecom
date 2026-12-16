import CartQuantity from "@/components/client/CartQuantity";
import { lineQuantityLimit } from "@/lib/cart";
import { formatMoney } from "@/lib/money";
import type { PricedCart } from "@/lib/pricing";

export default function CartLines({ cart }: { cart: PricedCart }) {
  return (
    <ul className="divide-y divide-line rounded-card border border-line bg-surface">
      {cart.lines.map((l) => (
        <li key={`${l.productId}:${l.variantId ?? ""}`} className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <p className="font-medium">{l.name}</p>
            <p className="text-sm text-muted">{formatMoney(l.unitPriceMinor, cart.currency)} each</p>
          </div>
          <CartQuantity productId={l.productId} variantId={l.variantId} quantity={l.quantity} max={lineQuantityLimit()} />
          <p className="w-24 text-right">{formatMoney(l.lineTotalMinor, cart.currency)}</p>
        </li>
      ))}
    </ul>
  );
}
