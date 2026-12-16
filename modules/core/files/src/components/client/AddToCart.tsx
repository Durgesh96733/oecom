"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function AddToCart({ productId, disabled }: { productId: string; disabled?: boolean }) {
  const router = useRouter();
  const [qty, setQty] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <label className="text-sm text-muted" htmlFor="qty">Quantity</label>
      <input id="qty" type="number" min={1} max={99} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} className="w-24 rounded-card border border-line bg-surface px-3 py-2" />
      <button
        type="button"
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          const r = await postJson("/api/cart", { productId, quantity: qty });
          setBusy(false);
          setMsg(r.ok ? "Added to cart." : (r.data.error ?? "Could not add to cart."));
          if (r.ok) router.refresh();
        }}
        className="rounded-card bg-brand px-5 py-3 font-medium text-white disabled:opacity-50"
      >
        {disabled ? "Unavailable" : busy ? "Adding…" : "Add to cart"}
      </button>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
    </div>
  );
}
