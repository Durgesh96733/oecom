"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function B2bCheckoutActions({ canRequestApproval }: { canRequestApproval: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const button = "rounded-card border border-line px-3 py-1";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canRequestApproval && (
        <button className={button} onClick={async () => {
          const r = await postJson("/api/approvals", {});
          setMsg(r.ok ? "Approval requested." : (r.data.error ?? "Could not request approval."));
          if (r.ok) router.refresh();
        }}>Request approval</button>
      )}
      <button className={button} onClick={async () => {
        const r = await postJson("/api/quotes", {});
        setMsg(r.ok ? "Quote requested. You'll find it in your account." : (r.data.error ?? "Could not request a quote."));
      }}>Request a quote instead</button>
      {msg && <span role="status">{msg}</span>}
    </div>
  );
}
