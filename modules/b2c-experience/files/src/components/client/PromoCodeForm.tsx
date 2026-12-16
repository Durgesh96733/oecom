"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "./b2c-send";

export default function PromoCodeForm({ applied }: { applied: string | null }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  if (applied) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span>Promo code: {applied}</span>
        <button className="underline" onClick={async () => { await sendJson("DELETE", "/api/coupons/apply"); router.refresh(); }}>Remove</button>
      </div>
    );
  }
  return (
    <form className="flex flex-wrap items-center gap-2 text-sm" action={async (fd) => {
      const r = await sendJson("POST", "/api/coupons/apply", { code: String(fd.get("code") ?? "") });
      setMsg(r.ok ? null : (r.data.error ?? "This code isn't valid."));
      if (r.ok) router.refresh();
    }}>
      <label className="flex items-center gap-2">Promo code<input name="code" required maxLength={32} autoComplete="off" className="w-40 rounded-card border border-line bg-surface px-2 py-1 uppercase" /></label>
      <button className="rounded-card border border-line px-3 py-1">Apply</button>
      {msg && <span role="alert" className="text-red-700">{msg}</span>}
    </form>
  );
}
