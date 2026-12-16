"use client";
import { useState } from "react";
import { postJson } from "./post";

export default function AccountActions() {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        className="self-start rounded-card border border-line px-4 py-2"
        onClick={async () => {
          const res = await fetch("/api/account/export", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" });
          if (!res.ok) return setMsg("Export failed.");
          const url = URL.createObjectURL(await res.blob());
          const a = document.createElement("a");
          a.href = url;
          a.download = "my-data.json";
          a.click();
          URL.revokeObjectURL(url);
        }}
      >
        Download my data
      </button>
      <button
        type="button"
        className="self-start rounded-card border border-red-300 px-4 py-2 text-red-700"
        onClick={async () => {
          if (window.prompt('Type "DELETE MY ACCOUNT" to permanently delete your account.') !== "DELETE MY ACCOUNT") return;
          const r = await postJson("/api/account/delete", { confirm: "DELETE MY ACCOUNT" });
          if (r.ok) window.location.assign("/");
          else setMsg(r.data.error ?? "Deletion failed.");
        }}
      >
        Delete my account
      </button>
      {msg && <p role="alert" className="text-sm text-red-700">{msg}</p>}
    </div>
  );
}
