"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

/** Adds an earlier order's items to the cart through the normal cart API (prices are recalculated by the server). */
export default function Reorder({ lines }: { lines: { productId: string; variantId: string | null; quantity: number }[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <button
        className="underline"
        onClick={async () => {
          let failed = 0;
          for (const l of lines) {
            const r = await postJson("/api/cart", { productId: l.productId, quantity: l.quantity, ...(l.variantId ? { variantId: l.variantId } : {}) });
            if (!r.ok) failed++;
          }
          if (failed === 0) router.push("/cart");
          else setMsg(`${failed} item(s) are no longer available.`);
        }}
      >
        Order again
      </button>
      {msg && <span role="status">{msg}</span>}
    </span>
  );
}
