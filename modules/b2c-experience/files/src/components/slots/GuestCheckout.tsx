import GuestForm from "@/components/client/GuestForm";
import { findCart } from "@/lib/cart";
import { pageContext } from "@/lib/page";
import { GUEST_CHECKOUT, GUEST_KINDS } from "@/modules/b2c-experience/settings";

/** Offered in the account step to visitors who are not signed in, for carts with physical items only. */
export default async function GuestCheckout() {
  if (!GUEST_CHECKOUT) return null;
  const { actor, cartToken } = await pageContext();
  if (actor.kind === "user") return null;
  const cart = await findCart(cartToken);
  if (!cart || cart.lines.length === 0 || !cart.lines.every((l) => GUEST_KINDS.has(l.product.kind))) return null;
  return <GuestForm />;
}
