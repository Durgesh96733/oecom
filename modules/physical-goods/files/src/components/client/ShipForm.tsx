"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function ShipForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      action={async (f) => {
        const r = await postJson(`/api/admin/orders/${encodeURIComponent(orderId)}/ship`, { carrier: String(f.get("carrier") ?? ""), trackingNumber: String(f.get("tracking") ?? "") });
        if (r.ok) router.refresh();
        else setErr(r.data.error ?? "Could not mark as shipped.");
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input name="carrier" required placeholder="Carrier" maxLength={40} className="w-28 rounded-card border border-line bg-surface px-2 py-1 text-sm" />
      <input name="tracking" required placeholder="Tracking no." maxLength={40} className="w-36 rounded-card border border-line bg-surface px-2 py-1 text-sm" />
      <button className="rounded-card bg-brand px-3 py-1 text-sm text-white">Mark shipped</button>
      {err && <span role="alert" className="text-sm text-red-700">{err}</span>}
    </form>
  );
}
