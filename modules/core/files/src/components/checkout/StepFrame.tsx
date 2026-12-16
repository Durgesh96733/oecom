import type { ReactNode } from "react";
import type { StepProps } from "./types";

export default function StepFrame({ title, status, children }: { title: string; status: StepProps["status"]; children?: ReactNode }) {
  return (
    <section aria-current={status === "current" ? "step" : undefined} className={`rounded-card border p-5 ${status === "current" ? "border-brand bg-surface" : "border-line"}`}>
      <h2 className="flex items-center justify-between font-medium">
        {title}
        {status === "done" && <span className="text-sm text-muted">Done</span>}
      </h2>
      {status === "current" && <div className="mt-4">{children}</div>}
    </section>
  );
}
