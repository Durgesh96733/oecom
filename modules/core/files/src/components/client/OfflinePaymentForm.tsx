"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

/** Record the exact total as received, or cancel. The server checks role, state and amount. */
export default function OfflinePaymentForm({ orderId, totalMinor, totalLabel }: { orderId: string; totalMinor: number; totalLabel: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const base = `/api/admin/orders/${encodeURIComponent(orderId)}`;
  const field = "rounded-card border border-line bg-surface px-2 py-1";
  return (
    <span className="flex flex-wrap items-center gap-2">
      <form className="flex flex-wrap items-center gap-2" action={async (f) => {
        const r = await postJson(`${base}/payment`, { amountMinor: totalMinor, reference: String(f.get("ref") ?? "") });
        setMsg(r.ok ? "Payment recorded." : (r.data.error ?? "Could not record the payment."));
        if (r.ok) router.refresh();
      }}>
        <input name="ref" required maxLength={60} placeholder="Receipt / UTR / cheque no." className={field} />
        <button className="rounded-card bg-brand px-3 py-1 text-white">Record {totalLabel} received</button>
      </form>
      <button className="rounded-card border border-line px-3 py-1" onClick={async () => {
        const r = await postJson(`${base}/cancel`, { reason: "Cancelled by the store" });
        setMsg(r.ok ? "Cancelled." : (r.data.error ?? "Could not cancel."));
        if (r.ok) router.refresh();
      }}>Cancel order</button>
      {msg && <span role="status">{msg}</span>}
    </span>
  );
}
