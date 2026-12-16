"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

/** Quantity editor for one cart line. Sends the line's option (variant) too, so option lines update correctly. */
export default function CartQuantity({ productId, variantId, quantity, max }: { productId: string; variantId: string | null; quantity: number; max: number }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const set = async (q: number) => {
    const r = await postJson("/api/cart", { productId, quantity: q, ...(variantId ? { variantId } : {}) });
    if (r.ok) {
      setErr(null);
      router.refresh();
    } else setErr(r.data.error ?? "Could not update the quantity.");
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-label="Decrease quantity" onClick={() => set(quantity - 1)} className="h-8 w-8 rounded-card border border-line">−</button>
      <input
        aria-label="Quantity"
        type="number"
        min={1}
        max={max}
        defaultValue={quantity}
        key={quantity}
        onBlur={(e) => {
          const q = Number(e.currentTarget.value);
          if (Number.isInteger(q) && q >= 1 && q <= max && q !== quantity) void set(q);
        }}
        className="w-20 rounded-card border border-line bg-surface px-2 py-1 text-center"
      />
      <button type="button" aria-label="Increase quantity" disabled={quantity >= max} onClick={() => set(quantity + 1)} className="h-8 w-8 rounded-card border border-line">+</button>
      <button type="button" onClick={() => set(0)} className="ml-3 text-sm text-muted underline">Remove</button>
      {err && <span role="alert" className="text-sm text-red-700">{err}</span>}
    </div>
  );
}
