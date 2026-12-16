"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

async function send(method: "PATCH" | "DELETE", url: string, body?: unknown) {
  const res = await fetch(url, { method, credentials: "same-origin", headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return { ok: res.ok, data };
}

const digits = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

type Props =
  | { mode: "create" }
  | { mode: "invite" }
  | { mode: "limit"; limitMinor: number; currency: string }
  | { mode: "member"; memberId: string; role: string };

/** Company forms. Every rule (role, company, limits) is enforced on the server. */
export default function CompanyForms(p: Props) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const done = (r: { ok: boolean; data: { error?: string } }, ok: string) => {
    setMsg(r.ok ? ok : (r.data.error ?? "That did not work."));
    if (r.ok) router.refresh();
  };
  const field = "rounded-card border border-line bg-surface px-2 py-1 text-sm";
  const button = "rounded-card border border-line px-3 py-1 text-sm";
  const note = msg && <span role="status" className="text-sm">{msg}</span>;
  if (p.mode === "create")
    return (
      <form className="flex flex-wrap gap-2" action={async (f) => {
        const taxId = String(f.get("taxId") ?? "").trim();
        done(await postJson("/api/company", { name: String(f.get("name") ?? ""), ...(taxId ? { taxId } : {}) }), "Company created. The store will review it.");
      }}>
        <input name="name" required minLength={2} maxLength={100} placeholder="Company name" className={field} />
        <input name="taxId" maxLength={30} placeholder="Tax ID (optional)" className={field} />
        <button className={button}>Create company</button>{note}
      </form>
    );
  if (p.mode === "invite")
    return (
      <form className="flex flex-wrap gap-2" action={async (f) => done(await postJson("/api/company/invites", { email: String(f.get("email") ?? ""), role: String(f.get("role") ?? "buyer") }), "Invitation sent.")}>
        <input name="email" type="email" required maxLength={254} placeholder="colleague@company.com" className={field} />
        <select name="role" className={field} defaultValue="buyer"><option value="buyer">Buyer</option><option value="approver">Approver</option><option value="admin">Admin</option></select>
        <button className={button}>Invite</button>{note}
      </form>
    );
  if (p.mode === "limit")
    return (
      <form className="flex flex-wrap items-center gap-2" action={async (f) => {
        const major = Number(f.get("limit"));
        done(await send("PATCH", "/api/company", { approvalLimitMinor: Math.round(major * 10 ** digits(p.currency)) }), "Saved.");
      }}>
        <label className="text-sm">Approval limit for buyers ({p.currency}) <input name="limit" type="number" min={0} step="any" defaultValue={p.limitMinor / 10 ** digits(p.currency)} className={`${field} w-28`} /></label>
        <button className={button}>Save</button>{note}
      </form>
    );
  return (
    <span className="flex flex-wrap items-center gap-2">
      <select aria-label="Role" defaultValue={p.role} className={field} onChange={async (e) => done(await send("PATCH", `/api/company/members/${encodeURIComponent(p.memberId)}`, { role: e.target.value }), "Role changed.")}>
        <option value="buyer">Buyer</option><option value="approver">Approver</option><option value="admin">Admin</option>
      </select>
      <button className={button} onClick={async () => done(await send("DELETE", `/api/company/members/${encodeURIComponent(p.memberId)}`), "Removed.")}>Remove</button>
      {note}
    </span>
  );
}
