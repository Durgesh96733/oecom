import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { StoreConfig } from "../config/storeConfig.js";
import { serializeStoreConfig } from "../config/storeConfig.js";
import { assertSafeRelPath, collisionKey } from "../fs-safe/paths.js";
import type { PlannedFile } from "../fs-safe/writer.js";
import type { ModuleManifest } from "../manifest/types.js";
import { render, type EscapeMode } from "../render/render.js";
import type { ResolvedProfile } from "../resolve/resolveProfile.js";
import type { ValidatedTemplate } from "../template-source/validate.js";
import { mergePrismaSchema, type Extension, type FragmentInput } from "./prisma.js";

/**
 * Composition (Phase 2, templates Phase 4). Layer order: core files -> other active modules ->
 * niche pack -> template (tokens, CSS, fonts, layout variants) -> user overrides (presentation only).
 *
 * Rules:
 * - Only modules with status "stable" contribute code. Stubs contribute nothing, so the
 *   generated project contains no dead code for them (smaller attack surface); they are listed
 *   in src/generated/modules.ts as planned.
 * - Two modules writing the same path is an error. A module may not overwrite core files;
 *   it extends the app through checkout steps, layout slots, schema fragments and routes.
 * - Module files are first-party and copied verbatim. Only files ending in ".tpl" are rendered,
 *   by the logic-less renderer, with escaping chosen from the target file type.
 * - Everything goes through the same path validation and write plan as untrusted input.
 */

export class ComposeError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join("\n"));
    this.name = "ComposeError";
  }
}

export interface ComposeInput {
  config: StoreConfig;
  profile: ResolvedProfile;
  catalog: readonly ModuleManifest[];
  modulesDir: string;
  generatorVersion: string;
  /** The validated template (built-in or custom). Omitted only in unit tests: default look. */
  template?: ValidatedTemplate;
}

/** Layout variants core pages understand, with defaults (template.json may choose others). */
export const LAYOUT_DEFAULTS = { home: "hero-grid", catalog: "grid", productPage: "gallery-left", cart: "page", account: "sidebar" } as const;

interface SourceFile {
  module: string;
  path: string; // relative to the module's files/ (or tests/security/) folder
  bytes: Uint8Array;
}

async function walk(root: string, module: string, prefix = "", depth = 0): Promise<SourceFile[]> {
  if (depth > 12) throw new ComposeError([`${module}: folders nested too deep`]);
  const out: SourceFile[] = [];
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    const abs = join(root, e.name);
    const st = await lstat(abs);
    if (st.isSymbolicLink()) throw new ComposeError([`${module}/${rel}: symlinks are not allowed in modules`]);
    if (st.isDirectory()) out.push(...(await walk(abs, module, rel, depth + 1)));
    else if (st.isFile()) out.push({ module, path: assertSafeRelPath(rel), bytes: await readFile(abs) });
  }
  return out;
}

function escapeFor(target: string): EscapeMode {
  if (target.endsWith(".json")) return "json";
  if (/\.(ts|tsx|js|mjs|cjs)$/.test(target)) return "js-string";
  if (/\.(md|html)$/.test(target)) return "html";
  return "slug";
}

/** Token name "color.mutedText" -> CSS variable "color-muted-text" (matches core tokens.css). */
export const cssVar = (token: string) => token.replace(".", "-").replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const importPath = (componentPath: string) => `@/${componentPath.replace(/^src\//, "").replace(/\.(tsx?|jsx?)$/, "")}`;

export async function composeStore(input: ComposeInput): Promise<PlannedFile[]> {
  const { config, profile, catalog, modulesDir } = input;
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const active = profile.modules.map((m) => byId.get(m.id)).filter((m): m is ModuleManifest => Boolean(m));
  const stable = active.filter((m) => m.status === "stable");
  if (!stable.some((m) => m.id === "core")) throw new ComposeError(["the core module must be stable to generate a store"]);
  // core first, then the rest alphabetically: deterministic layering
  stable.sort((a, b) => (a.id === "core" ? -1 : b.id === "core" ? 1 : a.id < b.id ? -1 : 1));

  const vars = new Map<string, string>([
    ["project.name", config.project.name],
    ["project.displayName", config.project.displayName],
    ["project.currency", config.project.currency],
    ["project.locale", config.project.locale],
    ["generator.version", input.generatorVersion],
    ["answers.productTypes", config.answers.productTypes.join(",")],
  ]);

  const out = new Map<string, { owner: string; file: PlannedFile }>();
  const problems: string[] = [];
  const put = (owner: string, path: string, content: Uint8Array | string) => {
    const key = collisionKey(path);
    const prev = out.get(key);
    if (prev) problems.push(`${path} is written by both ${prev.owner} and ${owner}`);
    else out.set(key, { owner, file: { path, content } });
  };

  const fragments: FragmentInput[] = [];
  const extensions: Extension[] = [];
  for (const m of stable) {
    const base = join(modulesDir, m.id);
    for (const f of await walk(join(base, "files"), m.id)) {
      if (f.path.endsWith(".tpl")) {
        const target = f.path.slice(0, -4);
        try {
          put(m.id, target, render(new TextDecoder().decode(f.bytes), vars, escapeFor(target)));
        } catch (e) {
          problems.push(`${m.id}/${f.path}: ${e instanceof Error ? e.message : "render failed"}`);
        }
      } else put(m.id, f.path, f.bytes);
    }
    for (const f of await walk(join(base, "tests", "security"), m.id)) put(m.id, `tests/security/${f.path}`, f.bytes);
    for (const frag of m.contributes.dataModels.fragments) {
      try {
        fragments.push({ module: m.id, file: frag, text: await readFile(join(base, ...frag.split("/")), "utf8") });
      } catch {
        problems.push(`${m.id}: schema fragment ${frag} is missing`);
      }
    }
    for (const x of m.contributes.dataModels.extends) extensions.push({ module: m.id, ...x });
  }

  // Prisma: one schema per provider (SQLite for development, PostgreSQL for production).
  try {
    put("generator", "prisma/schema.prisma", mergePrismaSchema(fragments, extensions, "sqlite"));
    put("generator", "prisma/schema.postgres.prisma", mergePrismaSchema(fragments, extensions, "postgresql"));
  } catch (e) {
    problems.push(...(e instanceof Error ? [e.message] : ["schema merge failed"]));
  }

  // Checkout pipeline: steps from stable modules only, in resolver order.
  const steps = profile.checkout.filter((s) => stable.some((m) => m.id === s.module));
  const stepImports = steps.map((s, i) => `import Step${i} from "${importPath(s.component)}";`);
  const stepRows = steps.map(
    (s, i) => `  { id: ${JSON.stringify(s.id)}, order: ${s.order}, when: ${JSON.stringify(s.when)}, terminal: ${s.terminal === true}, module: ${JSON.stringify(s.module)}, Component: Step${i} },`,
  );
  put("generator", "src/generated/checkout-steps.tsx", [
    "// GENERATED — checkout pipeline assembled from the active modules. Do not edit.",
    ...stepImports,
    "",
    "export const CHECKOUT_STEPS = [",
    ...stepRows,
    "] as const;",
    "",
    "export type CheckoutStepId = (typeof CHECKOUT_STEPS)[number][\"id\"];",
    "",
  ].join("\n"));
  const handlerSteps = steps.filter((s) => s.serverHandler);
  put("generator", "src/generated/checkout-handlers.ts", [
    "// GENERATED — server-side step handlers. Do not edit.",
    'import "server-only";',
    ...handlerSteps.map((s, i) => `import * as H${i} from "${importPath(s.serverHandler as string)}";`),
    'import type { StepHandler } from "@/lib/checkout/types";',
    "",
    "export const STEP_HANDLERS: Record<string, StepHandler> = {",
    ...handlerSteps.map((s, i) => `  ${JSON.stringify(s.id)}: H${i}.handler,`),
    "};",
    "",
  ].join("\n"));

  // Layout slots
  const slotEntries = stable.flatMap((m) => Object.entries(m.contributes.layouts).map(([slot, comp]) => ({ slot, comp, module: m.id })));
  slotEntries.sort((a, b) => (a.slot < b.slot ? -1 : 1));
  put("generator", "src/generated/slots.tsx", [
    "// GENERATED — layout slots filled by the active modules. Do not edit.",
    ...slotEntries.map((e, i) => `import Slot${i} from "${importPath(e.comp)}";`),
    "",
    "export const SLOTS = {",
    ...slotEntries.map((e, i) => `  ${JSON.stringify(e.slot)}: Slot${i},`),
    "} as const;",
    "",
  ].join("\n"));

  // Modules, env and security profile
  const planned = active.filter((m) => m.status === "stub").map((m) => m.id);
  put("generator", "src/generated/modules.ts", [
    "// GENERATED — which modules this store was built from. Do not edit.",
    `export const ACTIVE_MODULES = ${JSON.stringify(stable.map((m) => m.id))} as const;`,
    `export const PLANNED_MODULES = ${JSON.stringify(planned)} as const;`,
    `export const FEATURES = ${JSON.stringify([...new Set(stable.flatMap((m) => m.contributes.features))].sort())} as const;`,
    `export const SECURITY_CONTROLS = ${JSON.stringify(profile.securityProfile.controls)} as const;`,
    "",
  ].join("\n"));
  const envDecls = new Map<string, ModuleManifest["contributes"]["env"][number]>();
  for (const m of stable) {
    for (const e of m.contributes.env) {
      const prev = envDecls.get(e.name);
      if (prev && JSON.stringify(prev) !== JSON.stringify(e)) problems.push(`env ${e.name} is declared differently by two modules`);
      envDecls.set(e.name, e);
    }
  }
  put("generator", "src/generated/env-decls.ts", [
    "// GENERATED — environment variables required by the active modules. Do not edit.",
    `export const ENV_DECLS = ${JSON.stringify([...envDecls.values()].sort((a, b) => (a.name < b.name ? -1 : 1)), null, 2)} as const;`,
    "",
  ].join("\n"));

  // Placeholder values that let `next build` run inside the Docker build stage, where no real
  // secrets exist. Never used at runtime: the final image does not contain this file, and the
  // server validates the real environment at start-up (env-validation-at-boot).
  const BUILD_VALUES: Record<string, (name: string) => string> = {
    "app-env": () => "test",
    "app-url": () => "http://localhost:3000",
    // The Docker image is PostgreSQL-only (prisma generate uses schema.postgres.prisma), so the
    // placeholder must select the pg adapter. Nothing connects to it during the build.
    "db-url": () => "postgresql://localhost:5432/build-time-only",
    "payment-provider": () => "test",
    "email-provider": () => "console",
    "secret-32": (n) => `build-time-only-not-a-real-secret-${n.toLowerCase().replace(/_/g, "-")}-0123456789abcdef`,
    bool: () => "false",
    nonempty: () => "build-time-only",
    email: () => "build@example.invalid",
    url: () => "https://example.invalid",
    "https-url": () => "https://example.invalid",
    int: () => "0",
    "time-zone": () => "UTC",
  };
  const buildEnv: string[] = [];
  for (const d of [...envDecls.values()].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!d.required && d.name !== "HIBP_CHECK") continue;
    const make = BUILD_VALUES[d.validator];
    if (!make) {
      problems.push(`env ${d.name}: no build-time placeholder for validator ${d.validator}`);
      continue;
    }
    buildEnv.push(`${d.name}='${make(d.name)}'`);
  }
  put("generator", "docker/build.env", [
    "# GENERATED — build-time placeholders for the Docker build stage only. Not secrets; never used at runtime.",
    ...buildEnv,
    "",
  ].join("\n"));

  // Module hooks (pricing, stock, adjustments, cart facts, policies), in layering order.
  const hookModules = stable.filter((m) => m.contributes.hooks);
  put("generator", "src/generated/hooks.ts", [
    "// GENERATED — extension hooks of the active modules, in layering order. Do not edit.",
    'import "server-only";',
    'import type { StoreHooks } from "@/lib/hooks";',
    ...hookModules.map((m, i) => `import h${i} from "${importPath(m.contributes.hooks as string)}";`),
    "",
    `export const HOOKS: readonly StoreHooks[] = [${hookModules.map((_, i) => `h${i}`).join(", ")}];`,
    "",
  ].join("\n"));

  // Owner's answers to module follow-up questions, available at runtime (values already validated).
  put("generator", "src/generated/settings.ts", [
    "// GENERATED from store.config.json answers. Do not edit; change the config and regenerate.",
    `export const PRODUCT_TYPES = ${JSON.stringify(config.answers.productTypes)} as const;`,
    `export const BUSINESS_MODELS = ${JSON.stringify(config.answers.businessModels)} as const;`,
    `export const NICHE = ${JSON.stringify(config.answers.niche.preset)};`,
    `export const CUSTOMER_TYPE = ${JSON.stringify(config.answers.customerType)} as const;`,
    `export const SETTINGS: Readonly<Record<string, string | number | boolean | readonly string[]>> = ${JSON.stringify(config.answers.followUps, null, 2)};`,
    "",
  ].join("\n"));

  // Seed runner: every stable module's seed scripts, in layering order.
  // Catalog content first (core, then the niche pack's sample products), then modules that enrich it
  // (variants, tiers, plans…). Otherwise module order.
  const seedRank = (m: ModuleManifest) => (m.id === "core" ? 0 : m.kind === "niche-pack" ? 1 : 2);
  const seeds = [...stable].sort((a, b) => seedRank(a) - seedRank(b)).flatMap((m) => m.contributes.seed.map((p) => ({ module: m.id, path: p })));
  for (const sd of seeds) {
    if (!out.has(collisionKey(`${sd.path}`))) problems.push(`${sd.module}: seed ${sd.path} is missing from its files/`);
  }
  put("generator", "prisma/seed.ts", [
    "// GENERATED — runs every active module's seed script in order. Do not edit.",
    'import { PrismaLibSql } from "@prisma/adapter-libsql";',
    'import { PrismaPg } from "@prisma/adapter-pg";',
    'import { PrismaClient } from "../src/generated/prisma/client";',
    ...seeds.map((sd, i) => `import * as seed${i} from "./${sd.path.replace(/^prisma\//, "").replace(/\.ts$/, "")}";`),
    "",
    "type Seed = { default: (db: PrismaClient) => Promise<void>; afterAll?: (db: PrismaClient) => Promise<void> };",
    `const SEEDS: Seed[] = [${seeds.map((_, i) => `seed${i}`).join(", ")}];`,
    "",
    "try { process.loadEnvFile(\".env\"); } catch { /* use the real environment */ }",
    'const url = process.env.DATABASE_URL ?? "file:./dev.db";',
    'const db = new PrismaClient({ adapter: url.startsWith("file:") ? new PrismaLibSql({ url }) : new PrismaPg({ connectionString: url }) });',
    "// Pass 1 creates content in module order; pass 2 lets seeds enrich what every module created.",
    "for (const s of SEEDS) await s.default(db);",
    "for (const s of SEEDS) await s.afterAll?.(db);",
    "await db.$disconnect();",
    'console.log("Seed complete.");',
    "",
  ].join("\n"));

  // Product attributes declared by active modules (niche packs), for product pages and catalog filters.
  const attrs = new Map<string, NonNullable<ModuleManifest["contributes"]["attributes"]>[number]>();
  for (const m of stable) {
    for (const a of m.contributes.attributes ?? []) {
      if (attrs.has(a.key)) problems.push(`attribute ${a.key} is declared by two modules`);
      attrs.set(a.key, a);
    }
  }
  put("generator", "src/generated/attributes.ts", [
    "// GENERATED — product attributes declared by the active niche pack. Do not edit.",
    "export interface AttributeDef { key: string; label: string; type: \"text\" | \"enum\" | \"number\"; unit?: string; values?: readonly string[]; filterable: boolean }",
    `export const ATTRIBUTES: readonly AttributeDef[] = ${JSON.stringify([...attrs.values()], null, 2)};`,
    "",
  ].join("\n"));

  // Template (Phase 4): validated data only (D4). Tokens become CSS variables; stylesheets, fonts
  // and images are copied under src/styles/template/ so the bundler serves them from our origin.
  const tpl = input.template;
  const layout = { ...LAYOUT_DEFAULTS, ...(tpl?.manifest.layoutVariants ?? {}) };
  put("generator", "src/generated/layout.ts", [
    "// GENERATED from the template's layout variants. Do not edit; choose another template and regenerate.",
    "export interface Layout {",
    '  home: "hero-grid" | "editorial" | "catalog-first" | "minimal";',
    '  catalog: "grid" | "list" | "masonry";',
    '  productPage: "gallery-left" | "gallery-top" | "spec-table" | "split";',
    '  cart: "page" | "drawer";',
    '  account: "sidebar" | "tabs";',
    "}",
    `export const LAYOUT: Layout = ${JSON.stringify(layout, null, 2)};`,
    "",
  ].join("\n"));
  const sheets = tpl?.manifest.stylesheets ?? [];
  put("generator", "src/styles/template.css", [
    `/* GENERATED from template ${tpl ? `${tpl.manifest.id} ${tpl.manifest.version} (${tpl.integrity})` : "(none: default look)"}. */`,
    ...sheets.map((f) => `@import "./template/${f}";`),
    ":root {",
    ...Object.entries(tpl?.manifest.tokens ?? {}).sort().map(([k, v]) => `  --${cssVar(k)}: ${v};`),
    "}",
    "",
  ].join("\n"));
  if (tpl) {
    const copied = new Set([...sheets, ...(tpl.manifest.fonts ?? [])]);
    for (const f of tpl.files) {
      // Images referenced from CSS are copied too; template.json, the preview and docs are not.
      const isImage = /\.(png|jpe?g|webp|avif)$/i.test(f.path) && f.path !== tpl.manifest.preview;
      if (copied.has(f.path) || isImage) put(`template:${tpl.manifest.id}`, `src/styles/template/${assertSafeRelPath(f.path)}`, f.bytes);
    }
  }

  // Presentation overrides (values already restricted by the config schema).
  const tokens = config.overrides?.tokens ?? {};
  put("generator", "src/styles/overrides.css", [
    "/* GENERATED from store.config.json overrides. */",
    ":root {",
    ...Object.entries(tokens).sort().map(([k, v]) => `  --${cssVar(k)}: ${v};`),
    "}",
    "",
  ].join("\n"));

  put("generator", "store.config.json", serializeStoreConfig(config));

  if (problems.length) throw new ComposeError(problems);
  return [...out.values()].map((v) => v.file).sort((a, b) => (a.path < b.path ? -1 : 1));
}
