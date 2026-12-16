import PoStepForm from "@/components/client/PoStepForm";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default function CompanyPo({ status, stepData }: StepProps) {
  const saved = (stepData["company-po"] as { poNumber?: string | null } | undefined)?.poNumber ?? null;
  return (
    <StepFrame title="Purchase order" status={status}>
      {status === "done" && <p className="text-sm">{saved ? `PO ${saved}` : "No PO number"}</p>}
      {status === "current" && <PoStepForm />}
    </StepFrame>
  );
}
