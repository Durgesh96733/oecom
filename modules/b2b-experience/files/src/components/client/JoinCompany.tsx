"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export default function JoinCompany() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="mt-6 flex flex-col gap-3">
      <p className="text-sm">Accept the invitation with the account you are signed in to. Its e-mail must be the invited one.</p>
      <button
        className="self-start rounded-card bg-brand px-4 py-2 text-white"
        onClick={async () => {
          const token = window.location.hash.slice(1);
          // Remove the token from the address bar and history straight away.
          window.history.replaceState(null, "", window.location.pathname);
          const r = await postJson("/api/company/invites/accept", { token });
          if (r.ok) router.push("/account");
          else setMsg(r.status === 404 ? "This invitation is not valid for this account, was already used, or has expired." : (r.data.error ?? "Could not join."));
        }}
      >
        Join company
      </button>
      {msg && <p role="alert" className="text-sm text-red-700">{msg}</p>}
    </div>
  );
}
