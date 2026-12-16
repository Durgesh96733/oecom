"use client";
import { useState } from "react";
import { postJson } from "./post";

/** Enables TOTP two-factor authentication. Required for admin access. */
export default function TwoFactorSetup({ enabled }: { enabled: boolean }) {
  const [uri, setUri] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(enabled ? "Two-factor authentication is on." : null);
  if (enabled) return <p className="text-sm">{msg}</p>;
  return (
    <div className="flex flex-col gap-3">
      {!uri ? (
        <form
          action={async (f) => {
            const r = await postJson<{ totpURI?: string; backupCodes?: string[] }>("/api/auth/two-factor/enable", { password: String(f.get("password") ?? "") });
            if (r.ok && r.data.totpURI) { setUri(r.data.totpURI); setCodes(r.data.backupCodes ?? []); } else setMsg("Could not start setup. Check your password.");
          }}
          className="flex flex-col gap-2"
        >
          <label className="flex flex-col gap-1 text-sm">Confirm your password<input name="password" type="password" required autoComplete="current-password" className="rounded-card border border-line bg-surface px-3 py-2" /></label>
          <button className="self-start rounded-card bg-brand px-4 py-2 text-white">Set up two-factor authentication</button>
        </form>
      ) : (
        <form
          action={async (f) => {
            const r = await postJson("/api/auth/two-factor/verify-totp", { code: String(f.get("code") ?? "") });
            setMsg(r.ok ? "Two-factor authentication is on." : "That code did not work.");
          }}
          className="flex flex-col gap-2"
        >
          <p className="text-sm">Add this key to your authenticator app:</p>
          <code className="break-all rounded-card bg-surface p-2 text-xs">{uri}</code>
          <p className="text-sm">Save these backup codes somewhere safe:</p>
          <code className="rounded-card bg-surface p-2 text-xs">{codes.join(" ")}</code>
          <label className="flex flex-col gap-1 text-sm">Code from the app<input name="code" inputMode="numeric" pattern="[0-9]{6}" required className="rounded-card border border-line bg-surface px-3 py-2" /></label>
          <button className="self-start rounded-card bg-brand px-4 py-2 text-white">Verify</button>
        </form>
      )}
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </div>
  );
}
