import { FILTERABLE } from "@/lib/attributes";

/** Plain GET form: no JavaScript needed, and the server validates every parameter (lib/attributes.ts). */
export default function CatalogFilters({ selected }: { selected: readonly { key: string; value: string }[] }) {
  if (FILTERABLE.length === 0) return null;
  return (
    <form method="get" action="/products" className="flex flex-wrap items-end gap-3 text-sm" aria-label="Filter products">
      {FILTERABLE.map((def) => (
        <label key={def.key} className="flex flex-col gap-1">
          <span className="text-muted">{def.label}</span>
          <select name={def.key} defaultValue={selected.find((s) => s.key === def.key)?.value ?? ""} className="rounded-card border border-line bg-surface px-2 py-1">
            <option value="">Any</option>
            {(def.values ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
      ))}
      <button className="rounded-card border border-line px-3 py-1">Filter</button>
      {selected.length > 0 && <a href="/products" className="underline">Clear</a>}
    </form>
  );
}
