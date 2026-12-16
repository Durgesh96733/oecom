"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

/** Sign-in / sign-up form. Errors are shown exactly as the server phrases them (no enumeration). */
export default function AuthForm({ mode, next }: { mode: "sign-in" | "sign-up"; next: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(form: FormData) {
    setBusy(true);
    setMsg(null);
    if (needsCode) {
      const r = await postJson("/api/auth/two-factor/verify-totp", { code: String(form.get("code") ?? "") });
      setBusy(false);
      if (r.ok) router.push(next);
      else setMsg("That code did not work.");
      return;
    }
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    if (mode === "sign-up") {
      const r = await postJson("/api/auth/sign-up/email", { email, password, name: String(form.get("name") ?? "") });
      setBusy(false);
      setMsg(r.ok ? "Check your e-mail to confirm your address, then sign in." : (r.data.error ?? (r.data as { message?: string }).message ?? "Sign-up failed."));
      return;
    }
    const r = await postJson<{ twoFactorRedirect?: boolean; message?: string }>("/api/auth/sign-in/email", { email, password });
    setBusy(false);
    if (r.ok && r.data.twoFactorRedirect) setNeedsCode(true);
    else if (r.ok) router.push(next);
    else setMsg(r.data.message ?? r.data.error ?? "Invalid e-mail or password.");
  }

  return (
    <form action={onSubmit} className="flex max-w-sm flex-col gap-4">
      {needsCode ? (
        <label className="flex flex-col gap-1 text-sm">
          Authentication code
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required className="rounded-card border border-line bg-surface px-3 py-2" />
        </label>
      ) : (
        <>
          {mode === "sign-up" && (
            <label className="flex flex-col gap-1 text-sm">
              Name
              <input name="name" required maxLength={100} autoComplete="name" className="rounded-card border border-line bg-surface px-3 py-2" />
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            E-mail
            <input name="email" type="email" required maxLength={254} autoComplete="email" className="rounded-card border border-line bg-surface px-3 py-2" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Password {mode === "sign-up" && <span className="text-muted">(at least 12 characters)</span>}
            <input name="password" type="password" required minLength={mode === "sign-up" ? 12 : 1} maxLength={128} autoComplete={mode === "sign-up" ? "new-password" : "current-password"} className="rounded-card border border-line bg-surface px-3 py-2" />
          </label>
        </>
      )}
      <button disabled={busy} className="rounded-card bg-brand px-4 py-2 text-white disabled:opacity-50">{needsCode ? "Verify" : mode === "sign-in" ? "Sign in" : "Create account"}</button>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
    </form>
  );
}
