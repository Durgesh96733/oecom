import StepSubmit from "@/components/client/StepSubmit";
import { formatMoney } from "@/lib/money";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default function CartReview({ status, cart }: StepProps) {
  return (
    <StepFrame title="1. Review your cart" status={status}>
      <ul className="mb-4 text-sm">
        {cart.lines.map((l) => <li key={l.productId}>{l.quantity} × {l.name} — {formatMoney(l.lineTotalMinor, cart.currency)}</li>)}
      </ul>
      <StepSubmit stepId="cart-review" label="Continue" />
    </StepFrame>
  );
}
