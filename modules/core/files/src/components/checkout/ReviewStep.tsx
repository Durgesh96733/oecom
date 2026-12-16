import ReviewForm from "@/components/client/ReviewForm";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default function ReviewStep({ status }: StepProps) {
  return (
    <StepFrame title="Review and accept" status={status}>
      <ReviewForm />
    </StepFrame>
  );
}
