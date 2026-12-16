"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendJson } from "./b2c-send";

export default function GuestForm() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form className="mt-3 flex flex-col gap-2 border-t border-line pt-3 text-sm" action={async (fd) => {
      const r = await sendJson("POST", "/api/checkout/guest", { email: String(fd.get("email") ?? "") });
      if (r.ok) router.refresh();
      else setMsg(r.data.error ?? "Could not start guest checkout.");
    }}>
      <p>Or check out as a guest. We use this e-mail only to contact you about this order.</p>
      <label className="flex flex-col gap-1">E-mail<input name="email" type="email" required maxLength={254} autoComplete="email" className="rounded-card border border-line bg-surface px-3 py-2" /></label>
      <button className="self-start rounded-card border border-line px-4 py-2">Continue as guest</button>
      {msg && <p role="alert" className="text-red-700">{msg}</p>}
    </form>
  );
}
