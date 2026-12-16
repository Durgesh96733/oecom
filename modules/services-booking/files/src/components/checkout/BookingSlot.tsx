import SlotStepForm from "@/components/client/SlotStepForm";
import { db } from "@/lib/db";
import { findCart } from "@/lib/cart";
import { pageContext } from "@/lib/page";
import { openSlots, serviceOf } from "@/modules/services-booking/slots";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default async function BookingSlot({ status }: StepProps) {
  let options: { id: string; label: string; note: string }[] = [];
  let problem: string | null = null;
  if (status === "current") {
    const cart = await findCart((await pageContext()).cartToken);
    const svc = cart ? await serviceOf(db, cart.lines) : null;
    if (svc && "error" in svc) problem = svc.error;
    else if (svc) options = (await openSlots(db, svc.productId)).map((s) => ({ id: s.id, label: s.label, note: s.capacity > 1 ? `${s.left} left` : "" }));
  }
  return (
    <StepFrame title="Choose a time" status={status}>
      {problem ? <p className="text-sm">{problem}</p> : <SlotStepForm stepId="booking-slot" empty="Sorry — there are no free times right now." options={options} />}
    </StepFrame>
  );
}
