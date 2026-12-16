"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

const digits = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

/** The admin's offer: one unit price per line, shipping, validity. The server recomputes the total. */
export default function OfferForm({ id, currency, lines }: { id: string; currency: string; lines: { label: string; listMinor: number }[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const f = 10 ** digits(currency);
  const field = "w-28 rounded-card border border-line bg-surface px-2 py-1";
  return (
    <form className="flex flex-col gap-2" action={async (fd) => {
      const unitPricesMinor = lines.map((_, i) => Math.round(Number(fd.get(`p${i}`)) * f));
      const r = await postJson(`/api/admin/quotes/${encodeURIComponent(id)}/offer`, { unitPricesMinor, shippingMinor: Math.round(Number(fd.get("shipping")) * f), validDays: Number(fd.get("days")) });
      setMsg(r.ok ? "Offer sent." : (r.data.error ?? "Could not send the offer."));
      if (r.ok) router.refresh();
    }}>
      {lines.map((l, i) => (
        <label key={i} className="flex flex-wrap items-center justify-between gap-2">{l.label}<input name={`p${i}`} type="number" min={0} step="any" required defaultValue={l.listMinor / f} className={field} /></label>
      ))}
      <label className="flex items-center justify-between gap-2">Shipping ({currency})<input name="shipping" type="number" min={0} step="any" required defaultValue={0} className={field} /></label>
      <label className="flex items-center justify-between gap-2">Valid for (days)<input name="days" type="number" min={1} max={60} required defaultValue={14} className={field} /></label>
      <button className="self-start rounded-card bg-brand px-3 py-1 text-white">Send offer</button>
      {msg && <span role="status">{msg}</span>}
    </form>
  );
}
