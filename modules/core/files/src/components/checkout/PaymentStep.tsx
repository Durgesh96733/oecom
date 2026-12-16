import PayButton from "@/components/client/PayButton";
import { OFFLINE_METHODS } from "@/lib/checkout/engine";
import { findCart } from "@/lib/cart";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

/**
 * Payment happens on the provider's hosted page; this store never sees card details. Pay-later
 * methods (D16) are listed only if their rule allows them now — and checked again when placing the order.
 */
export default async function PaymentStep({ status, cart, stepData }: StepProps) {
  const offline: { method: string; label: string; description: string }[] = [];
  if (status === "current" && OFFLINE_METHODS.length) {
    const { actor, cartToken } = await pageContext();
    const c = await findCart(cartToken);
    if (actor.kind === "user" && c) {
      const kinds = [...new Set(c.lines.map((l) => l.product.kind))];
      for (const m of OFFLINE_METHODS) {
        if ((await m.eligible(db, { actor, priced: cart, cartKinds: kinds, stepData })) === null) offline.push({ method: m.method, label: m.label, description: m.description });
      }
    }
  }
  return (
    <StepFrame title="Payment" status={status}>
      <dl className="mb-4 grid grid-cols-2 gap-1 text-sm">
        <dt>Subtotal</dt><dd className="text-right">{formatMoney(cart.subtotalMinor, cart.currency)}</dd>
        {cart.discountMinor > 0 && <><dt>Discount{cart.discountLabel ? ` (${cart.discountLabel})` : ""}</dt><dd className="text-right">−{formatMoney(cart.discountMinor, cart.currency)}</dd></>}
        <dt>Tax</dt><dd className="text-right">{formatMoney(cart.taxMinor, cart.currency)}</dd>
        <dt>Shipping</dt><dd className="text-right">{formatMoney(cart.shippingMinor, cart.currency)}</dd>
        <dt className="font-medium">Total</dt><dd className="text-right font-medium">{formatMoney(cart.totalMinor, cart.currency)}</dd>
      </dl>
      <PayButton />
      {offline.map((m) => (
        <div key={m.method} className="mt-3">
          <PayButton method={m.method} label={m.label} />
          <p className="mt-1 text-xs text-muted">{m.description}</p>
        </div>
      ))}
    </StepFrame>
  );
}
