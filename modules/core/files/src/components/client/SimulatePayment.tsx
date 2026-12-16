"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function SimulatePayment({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="self-start rounded-card bg-brand px-4 py-2 text-white" onClick={async () => {
        const r = await postJson("/api/dev/test-payment", { orderId });
        if (r.ok) router.push(`/checkout/success?order=${encodeURIComponent(orderId)}`);
        else setMsg(r.data.error ?? "Failed.");
      }}>Simulate successful payment</button>
      {msg && <p role="alert" className="text-sm text-red-700">{msg}</p>}
    </div>
  );
}
