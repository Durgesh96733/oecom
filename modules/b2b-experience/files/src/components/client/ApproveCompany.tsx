"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function ApproveCompany({ id }: { id: string }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <button className="rounded-card bg-brand px-3 py-1 text-white" onClick={async () => {
        const r = await postJson(`/api/admin/companies/${encodeURIComponent(id)}/approve`, {});
        if (r.ok) router.refresh();
        else setErr(r.data.error ?? "Could not approve.");
      }}>Approve</button>
      {err && <span role="alert" className="text-red-700">{err}</span>}
    </span>
  );
}
