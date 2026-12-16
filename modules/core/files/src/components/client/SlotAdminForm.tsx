"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

/** Creates a time window (delivery or booking slot). Times are entered in the browser's local time. */
export default function SlotAdminForm({ url }: { url: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form className="flex flex-wrap items-end gap-2 text-sm" action={async (fd) => {
      const start = String(fd.get("start") ?? "");
      const end = String(fd.get("end") ?? "");
      const r = await postJson(url, { startsAt: start ? new Date(start).toISOString() : "", endsAt: end ? new Date(end).toISOString() : "", capacity: Number(fd.get("capacity")) });
      setMsg(r.ok ? "Added." : (r.data.error ?? "Could not add the window."));
      if (r.ok) router.refresh();
    }}>
      <label className="flex flex-col gap-1">Start<input name="start" type="datetime-local" required className="rounded-card border border-line bg-surface px-2 py-1" /></label>
      <label className="flex flex-col gap-1">End<input name="end" type="datetime-local" required className="rounded-card border border-line bg-surface px-2 py-1" /></label>
      <label className="flex flex-col gap-1">Capacity<input name="capacity" type="number" min={1} max={500} defaultValue={10} required className="w-24 rounded-card border border-line bg-surface px-2 py-1" /></label>
      <button className="rounded-card border border-line px-3 py-1">Add window</button>
      {msg && <span role="status">{msg}</span>}
    </form>
  );
}
