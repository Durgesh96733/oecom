"use client";
import { useState } from "react";
import { sendJson } from "./b2c-send";

export default function ProductReviewForm({ productId, moderated }: { productId: string; moderated: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (done) return <p role="status" className="text-sm">{moderated ? "Thank you! Your review will appear after a quick check." : "Thank you for your review!"}</p>;
  return (
    <form className="flex flex-col gap-2 text-sm" action={async (fd) => {
      const r = await sendJson("POST", "/api/reviews", { productId, rating: Number(fd.get("rating")), title: String(fd.get("title") ?? ""), body: String(fd.get("body") ?? "") });
      if (r.ok) setDone(true);
      else setMsg(r.data.error ?? "Could not save your review.");
    }}>
      <h3 className="font-medium">Write a review</h3>
      <label className="flex items-center gap-2">Rating
        <select name="rating" defaultValue="5" className="rounded-card border border-line bg-surface px-2 py-1">
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} ★</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1">Title<input name="title" required maxLength={120} className="rounded-card border border-line bg-surface px-3 py-2" /></label>
      <label className="flex flex-col gap-1">Review<textarea name="body" required maxLength={2000} rows={4} className="rounded-card border border-line bg-surface px-3 py-2" /></label>
      <button className="self-start rounded-card border border-line px-4 py-2">Submit review</button>
      {msg && <p role="alert" className="text-red-700">{msg}</p>}
    </form>
  );
}
