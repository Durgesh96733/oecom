"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function BookingSlotForm({ services }: { services: { id: string; name: string }[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  if (services.length === 0) return <p className="text-sm text-muted">Add a service product first.</p>;
  return (
    <form className="flex flex-wrap items-end gap-2 text-sm" action={async (fd) => {
      const start = String(fd.get("start") ?? "");
      const r = await postJson("/api/admin/booking-slots", { productId: String(fd.get("productId")), startsAt: start ? new Date(start).toISOString() : "", count: Number(fd.get("count")), capacity: Number(fd.get("capacity")) });
      setMsg(r.ok ? `Created ${String(r.data["created"])} slots.` : (r.data.error ?? "Could not create the slots."));
      if (r.ok) router.refresh();
    }}>
      <label className="flex flex-col gap-1">Service<select name="productId" className="rounded-card border border-line bg-surface px-2 py-1">{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="flex flex-col gap-1">First start<input name="start" type="datetime-local" required className="rounded-card border border-line bg-surface px-2 py-1" /></label>
      <label className="flex flex-col gap-1">How many<input name="count" type="number" min={1} max={50} defaultValue={8} className="w-20 rounded-card border border-line bg-surface px-2 py-1" /></label>
      <label className="flex flex-col gap-1">Places each<input name="capacity" type="number" min={1} max={100} defaultValue={1} className="w-20 rounded-card border border-line bg-surface px-2 py-1" /></label>
      <button className="rounded-card border border-line px-3 py-1">Create slots</button>
      {msg && <span role="status">{msg}</span>}
    </form>
  );
}
