/**
 * Regenerates matrix/profiles/*.store.config.json and schemas/examples/*.store.config.json from
 * the current resolver and catalog. Run after changing a module manifest:
 *   pnpm tsx scripts/regenerate-fixtures.ts
 * Their `resolved` sections are derived data, and the CLI refuses stale ones.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildStoreConfig, loadCatalog, loadTemplateFromPath, rankTemplates, serializeStoreConfig, type TemplateRef } from "../packages/core/src/index.js";

const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const catalog = await loadCatalog(root("modules"));
const A = (pt: string[], bm: string[], ct: string, niche: string, region = "none", followUps: Record<string, unknown> = {}, label?: string) => ({
  productTypes: pt, businessModels: bm, customerType: ct, niche: { preset: niche, ...(label ? { label } : {}) }, region, followUps,
});
const builtin: TemplateRef = { source: "builtin", id: "atelier" };

const matrix: [string, ReturnType<typeof A>][] = [
  ["01-physical-fashion-b2c", A(["physical"], ["one-time"], "b2c", "fashion")],
  ["02-digital-courses-b2c", A(["digital"], ["one-time"], "b2c", "courses")],
  ["03-services-booking-b2c", A(["services"], ["one-time"], "b2c", "generic")],
  ["04-perishable-subscription-in", A(["perishable"], ["subscription"], "b2c", "grocery", "in")],
  ["05-wholesale-electronics-b2b-in", A(["physical"], ["b2b-wholesale"], "b2b", "electronics", "in", { netTerms: "net-30" })],
  ["06-hybrid-physical-digital-both", A(["physical", "digital"], ["one-time", "subscription"], "both", "electronics")],
  ["07-dropship-petcare", A(["physical"], ["dropshipping"], "b2c", "pet-care")],
  ["08-print-on-demand-art", A(["physical"], ["print-on-demand"], "b2c", "art")],
  ["09-marketplace-fashion", A(["physical"], ["marketplace"], "b2c", "fashion")],
  ["10-digital-subscription-both-in", A(["digital"], ["subscription"], "both", "courses", "in")],
  ["11-services-subscription-b2b", A(["services"], ["subscription"], "b2b", "generic")],
  ["12-physical-perishable-dropship-both-in", A(["physical", "perishable"], ["one-time", "dropshipping"], "both", "pet-care", "in")],
];
const seen = new Set<string>();
// Each profile gets the built-in template the CLI would recommend for it, so CI covers all of them.
const builtins = await Promise.all(["atelier", "forge", "market"].map((id) => loadTemplateFromPath(root(`templates/${id}`))));
for (const [name, answers] of matrix) {
  const n = name.slice(0, 2);
  const best = rankTemplates(builtins, answers)[0]?.manifest.id ?? "atelier";
  const { config } = buildStoreConfig({ generatorVersion: "0.1.0", catalog, project: { name: `matrix-${n}`, displayName: `Matrix ${n}`, packageManager: "pnpm" }, answers, template: { source: "builtin", id: best } });
  config.resolved.modules.forEach((m) => seen.add(m.id));
  writeFileSync(root(`matrix/profiles/${name}.store.config.json`), serializeStoreConfig(config));
}
const uncovered = catalog.map((m) => m.id).filter((id) => !seen.has(id));
if (uncovered.length) throw new Error(`matrix does not cover: ${uncovered.join(", ")}`);

const ex1 = buildStoreConfig({ generatorVersion: "0.1.0", catalog,
  project: { name: "learn-shop", displayName: "Learn Shop", packageManager: "pnpm", currency: "USD", locale: "en-US" },
  answers: A(["digital"], ["one-time"], "b2c", "courses", "none", { downloadLimit: 5, licenseKeys: false }, "Photography courses"), template: builtin });
writeFileSync(root("schemas/examples/digital-courses-b2c.store.config.json"), serializeStoreConfig(ex1.config));
const ex2 = buildStoreConfig({ generatorVersion: "0.1.0", catalog,
  project: { name: "parts-depot", displayName: "Parts Depot", packageManager: "pnpm", currency: "INR", locale: "en-IN" },
  answers: A(["physical"], ["b2b-wholesale"], "b2b", "electronics", "in", { moqDefault: 10, requireApproval: true }),
  template: { source: "github", id: "forge", repo: "example-org/forge-template", commit: "0123456789abcdef0123456789abcdef01234567", integrity: "sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=" } });
writeFileSync(root("schemas/examples/physical-wholesale-b2b.store.config.json"), serializeStoreConfig(ex2.config));
console.log(`regenerated ${matrix.length} matrix profiles and 2 examples; all ${catalog.length} modules covered`);
