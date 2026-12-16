import type { Answers } from "../config/answers.js";
import type { TemplateManifest } from "./validate.js";

/**
 * Profile match score for template recommendations (uses only `supports`, which is data).
 * One point per product type, business model, customer type and niche the template supports.
 */
export function templateScore(t: Pick<TemplateManifest, "supports">, a: Answers): number {
  const has = (k: string, v: string) => (t.supports[k] ?? []).includes(v);
  return (
    a.productTypes.filter((x) => has("productTypes", x)).length +
    a.businessModels.filter((x) => has("businessModels", x)).length +
    (has("customerTypes", a.customerType) ? 1 : 0) +
    (has("niches", a.niche.preset) ? 2 : 0)
  );
}

/** Templates ordered best first; ties keep the given order (so the default stays stable). */
export function rankTemplates<T extends { manifest: Pick<TemplateManifest, "supports" | "id"> }>(templates: readonly T[], a: Answers): T[] {
  return templates.map((t, i) => ({ t, i, s: templateScore(t.manifest, a) })).sort((x, y) => y.s - x.s || x.i - y.i).map((x) => x.t);
}
