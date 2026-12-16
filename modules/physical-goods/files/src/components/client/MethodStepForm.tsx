"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export interface MethodOption {
  id: string;
  label: string;
  priceLabel: string;
}

/** Sends only the chosen method id; the server decides the price. */
export default function MethodStepForm({ methods }: { methods: MethodOption[] }) {
  const router = useRouter();
  const [methodId, setMethodId] = useState(methods[0]?.id ?? "");
  const [err, setErr] = useState<string | null>(null);
  if (methods.length === 0) return <p className="text-sm">Sorry — we do not ship to this address yet.</p>;
  return (
    <div className="flex flex-col gap-3">
      {methods.map((m) => (
        <label key={m.id} className={`flex items-center justify-between rounded-card border px-3 py-2 ${methodId === m.id ? "border-brand" : "border-line"}`}>
          <span className="flex items-center gap-2"><input type="radio" name="method" checked={methodId === m.id} onChange={() => setMethodId(m.id)} />{m.label}</span>
          <span className="text-sm">{m.priceLabel}</span>
        </label>
      ))}
      <button
        type="button"
        className="self-start rounded-card bg-brand px-4 py-2 text-white"
        onClick={async () => {
          const r = await postJson("/api/checkout/step/shipping-method", { methodId });
          if (r.ok) router.refresh();
          else setErr(r.data.error ?? "Please choose again.");
        }}
      >
        Continue
      </button>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
    </div>
  );
}
