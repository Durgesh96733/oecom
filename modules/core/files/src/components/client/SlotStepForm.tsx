"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

/** Sends only the chosen slot id to a checkout step; the server checks availability. */
export default function SlotStepForm({ stepId, options, empty }: { stepId: string; options: { id: string; label: string; note: string }[]; empty: string }) {
  const router = useRouter();
  const [slotId, setSlotId] = useState(options[0]?.id ?? "");
  const [err, setErr] = useState<string | null>(null);
  if (options.length === 0) return <p className="text-sm">{empty}</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label key={o.id} className={`flex items-center justify-between gap-2 rounded-card border px-3 py-2 text-sm ${slotId === o.id ? "border-brand" : "border-line"}`}>
            <span className="flex items-center gap-2"><input type="radio" name={stepId} checked={slotId === o.id} onChange={() => setSlotId(o.id)} />{o.label}</span>
            <span className="text-xs text-muted">{o.note}</span>
          </label>
        ))}
      </div>
      <button type="button" className="self-start rounded-card bg-brand px-4 py-2 text-white" onClick={async () => {
        const r = await postJson(`/api/checkout/step/${stepId}`, { slotId });
        if (r.ok) router.refresh();
        else setErr(r.data.error ?? "Please choose again.");
      }}>Continue</button>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
    </div>
  );
}
