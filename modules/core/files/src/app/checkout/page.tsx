import Link from "next/link";
import { CHECKOUT_STEPS } from "@/generated/checkout-steps";
import { STEP_HANDLERS } from "@/generated/checkout-handlers";
import { findCart, isGuestCartOfSomeoneElse } from "@/lib/cart";
import { applicableSteps, factsForCart, loadProgress } from "@/lib/checkout/engine";
import { pageContext } from "@/lib/page";
import { slotGroup } from "@/lib/slots";
import { priceCart } from "@/lib/pricing";

export const metadata = { title: "Checkout" };

/**
 * Renders the pipeline assembled from the active modules. The page only DISPLAYS progress;
 * every rule (order, validation, pricing) is enforced by the server-side engine.
 */
export default async function CheckoutPage() {
  const { actor, cartToken } = await pageContext();
  const cart = await findCart(cartToken);
  if (!cart || cart.lines.length === 0) return <p>Your cart is empty. <Link className="underline" href="/products">Keep shopping</Link></p>;
  // A cart left by a guest is handed over when the next checkout step is submitted (findCartFor).
  if (cart.userId && (actor.kind !== "user" || actor.id !== cart.userId) && !(await isGuestCartOfSomeoneElse(actor, cart))) return <p>Please <Link className="underline" href="/sign-in?next=/checkout">sign in</Link> to continue.</p>;
  const progress = await loadProgress(cart);
  const priced = await priceCart(cart.id, undefined, progress.data);
  const steps = applicableSteps(await factsForCart(cart));
  const firstOpen = steps.findIndex((s) => Object.prototype.hasOwnProperty.call(STEP_HANDLERS, s.id) && !progress.completed.includes(s.id));
  const paymentIdx = steps.findIndex((s) => s.id === "payment");
  const currentIdx = firstOpen >= 0 ? firstOpen : paymentIdx;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="font-display text-3xl">Checkout</h1>
      {steps.map((s, i) => {
        const Step = CHECKOUT_STEPS.find((x) => x.id === s.id)?.Component;
        if (!Step) return null;
        const status = i < currentIdx ? "done" : i === currentIdx ? "current" : "locked";
        return <Step key={s.id} status={status} cart={priced} signedIn={actor.kind === "user"} emailVerified={actor.kind === "user" && actor.emailVerified} guest={actor.kind === "user" && actor.guest} actorId={actor.kind === "user" ? actor.id : null} stepData={progress.data} />;
      })}
      {/* Optional module actions on a completed checkout, e.g. "request a quote" (checkout.* slots). */}
      {slotGroup("checkout.").map(([key, Slot]) => <Slot key={key} ready={firstOpen < 0} cart={priced} />)}
    </div>
  );
}
