import SlotStepForm from "@/components/client/SlotStepForm";
import { db } from "@/lib/db";
import { openSlots } from "@/modules/perishable-goods/slots";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default async function DeliverySlot({ status }: StepProps) {
  const slots = status === "current" ? await openSlots(db) : [];
  return (
    <StepFrame title="Delivery window" status={status}>
      <SlotStepForm stepId="delivery-slot" empty="Sorry — there are no delivery windows available right now." options={slots.map((s) => ({ id: s.id, label: s.label, note: `${s.left} left` }))} />
    </StepFrame>
  );
}
