"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export function SyncNow() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <button className="rounded-card border border-line px-3 py-1" onClick={async () => {
        const r = await postJson("/api/admin/suppliers/sync", {});
        setMsg(r.ok ? "Sync finished." : (r.data.error ?? "Sync failed."));
        router.refresh();
      }}>Sync now</button>
      {msg && <span role="status">{msg}</span>}
    </>
  );
}

const digits = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

export function ActivateDraft({ productId, currency, suggestedMinor }: { productId: string; currency: string; suggestedMinor: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const f = 10 ** digits(currency);
  return (
    <form className="flex items-center gap-2" action={async (fd) => {
      const r = await postJson(`/api/admin/suppliers/products/${encodeURIComponent(productId)}/activate`, { priceMinor: Math.round(Number(fd.get("price")) * f) });
      setMsg(r.ok ? "Published." : (r.data.error ?? "Could not publish."));
      if (r.ok) router.refresh();
    }}>
      <input name="price" type="number" min={0} step="any" defaultValue={suggestedMinor / f} aria-label="Retail price" className="w-28 rounded-card border border-line bg-surface px-2 py-1" />
      <button className="rounded-card border border-line px-3 py-1">Price and publish</button>
      {msg && <span role="status">{msg}</span>}
    </form>
  );
}
