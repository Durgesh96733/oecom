"use client";
import { useRouter } from "next/navigation";
import { sendJson } from "./b2c-send";

export default function ModerateReview({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const set = async (to: "published" | "hidden") => { await sendJson("PATCH", `/api/admin/reviews/${encodeURIComponent(id)}`, { status: to }); router.refresh(); };
  return (
    <span className="flex gap-2">
      {status !== "published" && <button className="rounded-card border border-line px-2 py-1" onClick={() => set("published")}>Publish</button>}
      {status !== "hidden" && <button className="rounded-card border border-line px-2 py-1" onClick={() => set("hidden")}>Hide</button>}
    </span>
  );
}
