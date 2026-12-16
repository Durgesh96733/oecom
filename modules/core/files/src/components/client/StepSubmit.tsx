"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

/** Submits a checkout step to the server, which validates it and records progress. */
export default function StepSubmit({ stepId, label, body = {}, disabled }: { stepId: string; label: string; body?: Record<string, unknown>; disabled?: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={disabled}
        onClick={async () => {
          const r = await postJson(`/api/checkout/step/${stepId}`, body);
          if (r.ok) router.refresh();
          else setErr(r.data.error ?? "Something went wrong.");
        }}
        className="rounded-card bg-brand px-4 py-2 text-white disabled:opacity-50"
      >
        {label}
      </button>
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
    </div>
  );
}
