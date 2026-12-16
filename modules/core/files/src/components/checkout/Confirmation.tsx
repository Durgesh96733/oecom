import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default function Confirmation({ status }: StepProps) {
  return <StepFrame title="Confirmation" status={status === "current" ? "locked" : status} />;
}
