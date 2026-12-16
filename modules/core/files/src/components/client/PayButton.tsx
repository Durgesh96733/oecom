"use client";
import { useState } from "react";
import { postJson } from "./post";

/** Places the order and goes to the hosted payment page. Card details never touch this store. */
export default function PayButton({ disabled, method, label }: { disabled?: boolean; method?: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          const r = await postJson<{ redirectUrl?: string }>("/api/checkout", method ? { method } : {});
          const url = r.data.redirectUrl;
          // Only follow redirects to a hosted payment page or our own pages (test payment, confirmation).
          if (r.ok && url && (url.startsWith("https://checkout.stripe.com/") || url.startsWith("https://rzp.io/") || new URL(url, window.location.href).origin === window.location.origin)) {
            window.location.assign(url);
          } else {
            setBusy(false);
            setErr(r.data.error ?? "Could not start payment.");
          }
        }}
        className={method ? "w-full rounded-card border border-line px-5 py-3 font-medium disabled:opacity-50" : "w-full rounded-card bg-brand px-5 py-3 font-medium text-white disabled:opacity-50"}
      >
        {busy ? "Please wait…" : (label ?? "Pay securely")}
      </button>
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
    </div>
  );
}
