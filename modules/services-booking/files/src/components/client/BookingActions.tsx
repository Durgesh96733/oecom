"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

async function send(method: "PATCH" | "DELETE", url: string, body?: unknown) {
  const res = await fetch(url, { method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as { error?: string } };
}

export default function BookingActions({ id, options }: { id: string; options: { id: string; label: string }[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const url = `/api/bookings/${encodeURIComponent(id)}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options.length > 0 && (
        <form className="flex items-center gap-2" action={async (fd) => {
          const r = await send("PATCH", url, { slotId: String(fd.get("slotId")) });
          setMsg(r.ok ? "Rescheduled." : (r.data.error ?? "Could not reschedule."));
          if (r.ok) router.refresh();
        }}>
          <select name="slotId" className="rounded-card border border-line bg-surface px-2 py-1">{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
          <button className="rounded-card border border-line px-3 py-1">Move</button>
        </form>
      )}
      <button className="text-sm underline" onClick={async () => {
        const r = await send("DELETE", url);
        setMsg(r.ok ? "Cancelled. We will refund your payment." : (r.data.error ?? "Could not cancel."));
        if (r.ok) router.refresh();
      }}>Cancel booking</button>
      {msg && <span role="status">{msg}</span>}
    </div>
  );
}
