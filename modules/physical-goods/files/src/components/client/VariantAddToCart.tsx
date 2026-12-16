"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export interface VariantOption {
  id: string;
  name: string;
  priceLabel: string;
  available: boolean;
}

/** Option picker + add to cart. Only ids and a quantity are sent; prices are shown for information only. */
export default function VariantAddToCart({ productId, variants }: { productId: string; variants: VariantOption[] }) {
  const router = useRouter();
  const first = variants.find((v) => v.available);
  const [variantId, setVariantId] = useState(first?.id ?? "");
  const [qty, setQty] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm text-muted">Option</legend>
        {variants.map((v) => (
          <label key={v.id} className={`flex items-center justify-between rounded-card border px-3 py-2 ${variantId === v.id ? "border-brand" : "border-line"} ${v.available ? "" : "opacity-50"}`}>
            <span className="flex items-center gap-2">
              <input type="radio" name="variant" value={v.id} disabled={!v.available} checked={variantId === v.id} onChange={() => setVariantId(v.id)} />
              {v.name}
            </span>
            <span className="text-sm text-muted">{v.available ? v.priceLabel : "Sold out"}</span>
          </label>
        ))}
      </fieldset>
      <label className="text-sm text-muted" htmlFor="qty">Quantity</label>
      <input id="qty" type="number" min={1} max={99} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} className="w-24 rounded-card border border-line bg-surface px-3 py-2" />
      <button
        type="button"
        disabled={!variantId}
        onClick={async () => {
          const r = await postJson("/api/cart", { productId, variantId, quantity: qty });
          setMsg(r.ok ? "Added to cart." : (r.data.error ?? "Could not add to cart."));
          if (r.ok) router.refresh();
        }}
        className="rounded-card bg-brand px-5 py-3 font-medium text-white disabled:opacity-50"
      >
        {variantId ? "Add to cart" : "Sold out"}
      </button>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
    </div>
  );
}
