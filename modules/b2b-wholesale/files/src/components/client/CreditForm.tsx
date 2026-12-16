"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

const digits = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

export default function CreditForm({ companyId, currency, limitMinor }: { companyId: string; currency: string; limitMinor: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const f = 10 ** digits(currency);
  return (
    <form className="flex items-center gap-2" action={async (fd) => {
      const r = await postJson(`/api/admin/companies/${encodeURIComponent(companyId)}/credit`, { creditLimitMinor: Math.round(Number(fd.get("limit")) * f) });
      setMsg(r.ok ? "Saved." : (r.data.error ?? "Could not save."));
      if (r.ok) router.refresh();
    }}>
      <input name="limit" type="number" min={0} step="any" defaultValue={limitMinor / f} aria-label="Credit limit" className="w-32 rounded-card border border-line bg-surface px-2 py-1" />
      <button className="rounded-card border border-line px-3 py-1">Set limit</button>
      {msg && <span role="status">{msg}</span>}
    </form>
  );
}
