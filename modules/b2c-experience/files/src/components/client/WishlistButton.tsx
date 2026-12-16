"use client";
import { useState } from "react";
import { sendJson } from "./b2c-send";

export default function WishlistButton({ productId, saved }: { productId: string; saved: boolean }) {
  const [state, setState] = useState(saved ? "Saved to your wishlist" : null);
  return state ? <p role="status" className="text-sm">{state}</p> : (
    <button className="self-start text-sm underline" onClick={async () => {
      const r = await sendJson("POST", "/api/wishlist", { productId });
      setState(r.ok && r.data["saved"] ? "Saved to your wishlist" : (r.data.error ?? (r.data["reason"] as string | undefined) ?? "Could not save."));
    }}>♡ Save to wishlist</button>
  );
}
