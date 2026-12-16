import MethodStepForm from "@/components/client/MethodStepForm";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { methodsFor, shippingCost, storedAddress } from "@/modules/physical-goods/shipping";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default async function ShippingMethod({ status, cart, stepData }: StepProps) {
  const address = storedAddress(stepData);
  const methods = status === "current" && address ? await methodsFor(db, address.country, cart.currency) : [];
  return (
    <StepFrame title="Shipping method" status={status}>
      <MethodStepForm
        methods={methods.map((m) => {
          const cost = shippingCost(m, cart.subtotalMinor);
          return { id: m.id, label: `${m.name} (${m.minDays}–${m.maxDays} days)`, priceLabel: cost === 0 ? "Free" : formatMoney(cost, cart.currency) };
        })}
      />
    </StepFrame>
  );
}
