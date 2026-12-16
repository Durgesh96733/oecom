import PromoCodeForm from "@/components/client/PromoCodeForm";
import { db } from "@/lib/db";
import { findCart } from "@/lib/cart";
import { pageContext } from "@/lib/page";

/** Promo code box on the cart page. The discount itself is computed by the server (see the cart total). */
export default async function PromoCode() {
  const { cartToken } = await pageContext();
  const cart = await findCart(cartToken);
  if (!cart) return null;
  const { couponCode } = (await db.cart.findUnique({ where: { id: cart.id }, select: { couponCode: true } })) ?? { couponCode: null };
  return <PromoCodeForm applied={couponCode} />;
}
