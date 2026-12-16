import type { PricedCart } from "@/lib/pricing";

export default function ShippingEstimate({ cart }: { cart: PricedCart }) {
  if (!cart.facts.includes("cart-has-physical")) return null;
  return <p className="text-right text-sm text-muted">Shipping is calculated at checkout from your address.</p>;
}
