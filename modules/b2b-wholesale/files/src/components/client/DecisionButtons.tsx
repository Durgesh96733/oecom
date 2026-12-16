"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

/** Approve/reject (approvals) or accept/decline (quotes). The server checks role, company and state. */
export default function DecisionButtons({ kind, id }: { kind: "approvals" | "quotes"; id: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [yes, no] = kind === "approvals" ? ["approve", "reject"] : ["accept", "decline"];
  const act = async (d: string) => {
    const r = await postJson<{ redirectUrl?: string }>(`/api/${kind}/${encodeURIComponent(id)}/${d}`, {});
    if (!r.ok) return setMsg(r.data.error ?? "That did not work.");
    const url = r.data.redirectUrl;
    // Payment page after accepting a quote: the server only returns provider or test-payment URLs.
    if (url && (url.startsWith("https://checkout.stripe.com/") || url.startsWith(`${window.location.origin}/checkout/test-payment`))) window.location.assign(url);
    else router.refresh();
  };
  return (
    <span className="flex items-center gap-2">
      <button className="rounded-card bg-brand px-3 py-1 text-white" onClick={() => act(yes as string)}>{yes === "approve" ? "Approve" : "Accept and pay"}</button>
      <button className="rounded-card border border-line px-3 py-1" onClick={() => act(no as string)}>{no === "reject" ? "Reject" : "Decline"}</button>
      {msg && <span role="alert" className="text-red-700">{msg}</span>}
    </span>
  );
}
