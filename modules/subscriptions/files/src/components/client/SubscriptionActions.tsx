"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function SubscriptionActions({ id, cancelling, canUpdateCard }: { id: string; cancelling: boolean; canUpdateCard: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const base = `/api/subscriptions/${encodeURIComponent(id)}`;
  const run = async (action: "cancel" | "resume") => {
    const r = await postJson(`${base}/${action}`, {});
    if (r.ok) router.refresh();
    else setErr(r.data.error ?? "That did not work. Please try again.");
  };
  const card = async () => {
    const r = await postJson<{ redirectUrl?: string }>(`${base}/payment-method`, {});
    const url = r.data.redirectUrl;
    // The server only returns provider billing-page URLs; checked again here before leaving the site.
    if (r.ok && url && url.startsWith("https://billing.stripe.com/")) window.location.assign(url);
    else setErr(r.data.error ?? "Card updates are not available right now.");
  };
  return (
    <span className="flex flex-wrap items-center gap-2">
      {cancelling ? (
        <button onClick={() => run("resume")} className="rounded-card border border-line px-3 py-1">Keep subscription</button>
      ) : (
        <button onClick={() => run("cancel")} className="rounded-card border border-line px-3 py-1">Cancel at period end</button>
      )}
      {canUpdateCard && <button onClick={card} className="rounded-card border border-line px-3 py-1">Update card</button>}
      {err && <span role="alert" className="text-red-700">{err}</span>}
    </span>
  );
}
