"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function GstStepForm() {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      action={async (f) => {
        const gstin = String(f.get("gstin") ?? "").trim();
        const r = await postJson("/api/checkout/step/gst-details", gstin ? { gstin } : {});
        if (r.ok) router.refresh();
        else setErr(r.data.error ?? "Please check the GSTIN.");
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input name="gstin" maxLength={15} placeholder="GSTIN (optional)" className="w-56 rounded-card border border-line bg-surface px-3 py-2 uppercase" />
      <button className="rounded-card bg-brand px-4 py-2 text-white">Continue</button>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
    </form>
  );
}
