"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "./b2c-send";

const digits = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

export default function CouponForm({ currency }: { currency: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const f = 10 ** digits(currency);
  return (
    <form className="grid gap-2 text-sm sm:grid-cols-3" action={async (fd) => {
      const type = String(fd.get("type"));
      const raw = Number(fd.get("value"));
      const maxUses = String(fd.get("maxUses") ?? "");
      const endsAt = String(fd.get("endsAt") ?? "");
      const code = String(fd.get("code") ?? "").trim();
      const r = await sendJson("POST", "/api/admin/coupons", {
        ...(code ? { code } : {}),
        type,
        value: type === "percent" ? Math.round(raw) : Math.round(raw * f),
        minSubtotalMinor: Math.round(Number(fd.get("min") || 0) * f),
        maxUses: maxUses ? Number(maxUses) : null,
        oncePerCustomer: fd.get("once") === "on",
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
      });
      setMsg(r.ok ? `Created ${String(r.data["code"])}` : (r.data.error ?? "Could not create the code."));
      if (r.ok) router.refresh();
    }}>
      <label className="flex flex-col gap-1">Code (empty = random)<input name="code" maxLength={32} className="rounded-card border border-line bg-surface px-2 py-1 uppercase" /></label>
      <label className="flex flex-col gap-1">Type<select name="type" className="rounded-card border border-line bg-surface px-2 py-1"><option value="percent">% off</option><option value="fixed">{currency} off</option></select></label>
      <label className="flex flex-col gap-1">Value<input name="value" type="number" min={1} step="any" required className="rounded-card border border-line bg-surface px-2 py-1" /></label>
      <label className="flex flex-col gap-1">Minimum spend<input name="min" type="number" min={0} step="any" className="rounded-card border border-line bg-surface px-2 py-1" /></label>
      <label className="flex flex-col gap-1">Max uses (empty = unlimited)<input name="maxUses" type="number" min={1} className="rounded-card border border-line bg-surface px-2 py-1" /></label>
      <label className="flex flex-col gap-1">Ends<input name="endsAt" type="datetime-local" className="rounded-card border border-line bg-surface px-2 py-1" /></label>
      <label className="flex items-center gap-2"><input name="once" type="checkbox" /> Once per customer</label>
      <button className="self-end rounded-card border border-line px-3 py-1">Create code</button>
      {msg && <p role="status" className="sm:col-span-3">{msg}</p>}
    </form>
  );
}
