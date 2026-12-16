import GstStepForm from "@/components/client/GstStepForm";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default function GstDetails({ status, stepData }: StepProps) {
  const saved = (stepData["gst-details"] as { gstin?: string | null } | undefined)?.gstin ?? null;
  return (
    <StepFrame title="GST details" status={status}>
      {status === "done" && <p className="text-sm">{saved ? `GSTIN ${saved}` : "No GSTIN (invoice without input tax credit)"}</p>}
      {status === "current" && <GstStepForm />}
    </StepFrame>
  );
}
