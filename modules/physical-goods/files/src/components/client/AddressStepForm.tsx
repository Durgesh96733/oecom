"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "./post";

export interface SavedAddress {
  id: string;
  label: string;
}

const FIELDS: [string, string, boolean, string][] = [
  ["fullName", "Full name", true, "name"],
  ["line1", "Address line 1", true, "address-line1"],
  ["line2", "Address line 2", false, "address-line2"],
  ["city", "City", true, "address-level2"],
  ["region", "State / region", false, "address-level1"],
  ["postalCode", "Postal code", true, "postal-code"],
  ["phone", "Phone (for the carrier)", false, "tel"],
];

export default function AddressStepForm({ saved, countries, defaultCountry }: { saved: SavedAddress[]; countries: readonly string[]; defaultCountry: string }) {
  const router = useRouter();
  const [choice, setChoice] = useState<string>(saved[0]?.id ?? "new");
  const [err, setErr] = useState<string | null>(null);
  async function submit(form: FormData) {
    let body: unknown;
    if (choice !== "new") body = { addressId: choice };
    else {
      const address: Record<string, string> = {};
      for (const [name] of FIELDS) {
        const v = String(form.get(name) ?? "").trim();
        if (v) address[name] = v;
      }
      address["country"] = String(form.get("country") ?? "");
      body = { address, save: form.get("save") === "on" };
    }
    const r = await postJson("/api/checkout/step/shipping-address", body);
    if (r.ok) router.refresh();
    else setErr(r.data.error ?? "Please check the address.");
  }
  return (
    <form action={submit} className="flex flex-col gap-3">
      {saved.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm text-muted">Ship to</legend>
          {saved.map((a) => (
            <label key={a.id} className="flex items-center gap-2 text-sm"><input type="radio" name="choice" checked={choice === a.id} onChange={() => setChoice(a.id)} />{a.label}</label>
          ))}
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="choice" checked={choice === "new"} onChange={() => setChoice("new")} />A new address</label>
        </fieldset>
      )}
      {choice === "new" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {FIELDS.map(([name, label, required, auto]) => (
            <label key={name} className="flex flex-col gap-1 text-sm">
              {label}
              <input name={name} required={required} maxLength={120} autoComplete={auto} className="rounded-card border border-line bg-surface px-3 py-2" />
            </label>
          ))}
          <label className="flex flex-col gap-1 text-sm">
            Country
            <select name="country" defaultValue={defaultCountry} autoComplete="country" className="rounded-card border border-line bg-surface px-3 py-2">
              {countries.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="save" defaultChecked /> Save this address to my account</label>
        </div>
      )}
      <button className="self-start rounded-card bg-brand px-4 py-2 text-white">Continue</button>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
    </form>
  );
}
