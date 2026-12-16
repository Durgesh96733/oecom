import "server-only";
import { ATTRIBUTES, type AttributeDef } from "@/generated/attributes";

/**
 * Catalog filters from the URL (?size=M&color=Navy). Only attributes the niche pack declares as
 * filterable are read, only with one of their declared values, at most MAX_FILTERS of them:
 * anything else is ignored. The result is used in a Prisma relation filter (no raw SQL).
 */
export const MAX_FILTERS = 5;
export const FILTERABLE: readonly AttributeDef[] = ATTRIBUTES.filter((a) => a.filterable && a.type === "enum");

export function parseFilters(params: Readonly<Record<string, string | string[] | undefined>>): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  for (const def of FILTERABLE) {
    if (!Object.prototype.hasOwnProperty.call(params, def.key)) continue;
    const raw = params[def.key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === "string" && (def.values ?? []).includes(value)) out.push({ key: def.key, value });
    if (out.length >= MAX_FILTERS) break;
  }
  return out;
}

export const whereForFilters = (filters: readonly { key: string; value: string }[]) =>
  filters.length ? { AND: filters.map((f) => ({ attributes: { some: { key: f.key, value: f.value } } })) } : {};

/** A product's attributes in the niche pack's order, with labels and units; unknown keys are not shown. */
export function describeAttributes(rows: readonly { key: string; value: string }[]) {
  return ATTRIBUTES.flatMap((def) => {
    const row = rows.find((r) => r.key === def.key);
    if (!row) return [];
    if (def.type === "enum" && !(def.values ?? []).includes(row.value)) return [];
    if (def.type === "number" && !/^-?\d{1,12}$|^-?\d{1,12}\.\d{1,6}$/.test(row.value)) return [];
    return [{ key: def.key, label: def.label, value: def.unit ? `${row.value} ${def.unit}` : row.value }];
  });
}
