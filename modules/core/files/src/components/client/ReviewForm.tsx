"use client";
import { useState } from "react";
import StepSubmit from "./StepSubmit";

export default function ReviewForm() {
  const [accepted, setAccepted] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        I accept the terms of sale and the privacy policy.
      </label>
      <StepSubmit stepId="review" label="Confirm" body={{ acceptTerms: true }} disabled={!accepted} />
    </div>
  );
}
