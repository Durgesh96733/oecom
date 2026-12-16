import Link from "next/link";
import { LAYOUT } from "@/generated/layout";
import { SLOTS } from "@/generated/slots";
import { findCart } from "@/lib/cart";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { priceCart } from "@/lib/pricing";
import { slotGroup } from "@/lib/slots";

export const metadata = { title: "Cart" };

export default async function CartPage() {
  const { cartToken } = await pageContext();
  const cart = await findCart(cartToken);
  if (!cart || cart.lines.length === 0) return <p>Your cart is empty. <Link className="underline" href="/products">Keep shopping</Link></p>;
  const priced = await priceCart(cart.id);
  const Lines = SLOTS["cart.lines"];
  return (
    // "drawer": lines with a side summary panel (a slide-over drawer needs client code; not built).
    <div className={LAYOUT.cart === "drawer" ? "grid gap-8 lg:grid-cols-3" : "flex flex-col gap-6"} data-layout={LAYOUT.cart}>
      <div className="flex flex-col gap-6 lg:col-span-2">
        <h1 className="font-display text-3xl">Your cart</h1>
        <Lines cart={priced} />
        {slotGroup("cart.", ["cart.lines"]).map(([key, Slot]) => <Slot key={key} cart={priced} />)}
      </div>
      <aside className={LAYOUT.cart === "drawer" ? "flex flex-col gap-4 self-start rounded-card border border-line bg-surface p-5 lg:sticky lg:top-6" : "flex items-center justify-end gap-6"}>
        {priced.discountMinor > 0 && <p className="text-sm">Discount{priced.discountLabel ? ` (${priced.discountLabel})` : ""} −{formatMoney(priced.discountMinor, priced.currency)}</p>}
        <p className="text-lg">Total {formatMoney(priced.totalMinor, priced.currency)}</p>
        <Link href="/checkout" className="rounded-card bg-brand px-5 py-3 text-center text-white">Checkout</Link>
      </aside>
    </div>
  );
}
