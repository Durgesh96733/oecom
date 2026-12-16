import type { ModuleManifest } from "../manifest/types.js";
import { resolveProfile, type Diagnostic, type ResolvedProfile } from "../resolve/resolveProfile.js";
import { validateFollowUps } from "../resolve/followUps.js";
import { formatAjvErrors, validateStoreConfigInputJson, validateStoreConfigJson } from "../schemas.js";
import { answersSchema, projectSchema, type Answers, type Project } from "./answers.js";
import { parseUntrustedJson, UnsafeInputError } from "./safeJson.js";

export const GENERATOR_NAME = "create-oecom-store";

export type TemplateRef =
  | { source: "builtin"; id: string }
  | { source: "path"; id: string; localPath: string; integrity: string }
  | { source: "github"; id: string; repo: string; commit: string; integrity: string };

export interface StoreConfig {
  schemaVersion: 1;
  generator: { name: string; version: string };
  project: Project;
  answers: Answers;
  resolved: { modules: { id: string; version: string }[]; securityProfile: { controls: string[] }; warnings: string[] };
  template: TemplateRef;
  overrides?: { tokens?: Record<string, string>; layoutVariants?: Record<string, string> };
}

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join("\n"));
    this.name = "ConfigError";
  }
}

const msgs = (ds: Diagnostic[]) => ds.map((d) => `${d.id}: ${d.message}`);

/** Builds a config from validated parts and self-checks it against the published schema. */
export function buildStoreConfig(args: {
  generatorVersion: string;
  project: unknown;
  answers: unknown;
  template: TemplateRef;
  overrides?: StoreConfig["overrides"];
  catalog: readonly ModuleManifest[];
}): { config: StoreConfig; profile: ResolvedProfile } {
  // Region defaults (e.g. India: INR, en-IN) unless the project sets its own currency/locale.
  const regionDefaults: Record<string, { currency: string; locale: string }> = { in: { currency: "INR", locale: "en-IN" } };
  const rd = regionDefaults[(args.answers as { region?: string }).region ?? ""];
  const project = projectSchema.safeParse(rd ? { ...rd, ...(args.project as object) } : args.project);
  if (!project.success) throw new ConfigError(project.error.issues.map((i) => `project.${i.path.join(".")}: ${i.message}`));
  const profile = resolveProfile(args.answers, args.catalog);
  if (!profile.ok || !profile.answers) throw new ConfigError(msgs(profile.errors));
  const fu = validateFollowUps(profile.followUps, profile.answers.followUps);
  if (fu.errors.length) throw new ConfigError(msgs(fu.errors));

  const config: StoreConfig = {
    schemaVersion: 1,
    generator: { name: GENERATOR_NAME, version: args.generatorVersion },
    project: project.data,
    answers: { ...profile.answers, followUps: fu.values },
    resolved: {
      modules: profile.modules.map(({ id, version }) => ({ id, version })),
      securityProfile: profile.securityProfile,
      warnings: profile.warnings.map((w) => w.id),
    },
    template: args.template,
    ...(args.overrides ? { overrides: args.overrides } : {}),
  };
  if (!validateStoreConfigJson(config)) throw new ConfigError(formatAjvErrors(validateStoreConfigJson.errors));
  return { config, profile };
}

/**
 * Loads an untrusted store.config.json (or an input file without `resolved`).
 * Order: bounded safe parse -> JSON Schema -> zod (sanitizing) -> resolve -> follow-ups ->
 * if `resolved` was supplied it must equal what the answers resolve to (tamper / drift check).
 */
export function loadStoreConfig(
  text: string | Uint8Array,
  catalog: readonly ModuleManifest[],
): { config: StoreConfig; profile: ResolvedProfile } {
  let data: unknown;
  try {
    data = parseUntrustedJson(text);
  } catch (e) {
    throw new ConfigError([e instanceof UnsafeInputError ? e.message : "could not read config"]);
  }
  if (!validateStoreConfigInputJson(data)) throw new ConfigError(formatAjvErrors(validateStoreConfigInputJson.errors));
  const input = data as Partial<StoreConfig> & { answers: unknown; project: unknown; template: TemplateRef };

  // zod re-validates and normalizes free text even though the JSON Schema already passed.
  const answers = answersSchema.safeParse(input.answers);
  if (!answers.success) throw new ConfigError(answers.error.issues.map((i) => `answers.${i.path.join(".")}: ${i.message}`));

  const built = buildStoreConfig({
    generatorVersion: input.generator?.version ?? "0.0.0",
    project: input.project,
    answers: answers.data,
    template: input.template,
    ...(input.overrides ? { overrides: input.overrides } : {}),
    catalog,
  });

  if (input.resolved) {
    const want = JSON.stringify(built.config.resolved);
    const got = JSON.stringify({
      modules: [...input.resolved.modules].sort((a, b) => (a.id < b.id ? -1 : 1)),
      securityProfile: { controls: [...input.resolved.securityProfile.controls].sort() },
      warnings: [...input.resolved.warnings].sort(),
    });
    if (want !== got) {
      throw new ConfigError([
        "E-RESOLVED-MISMATCH: the 'resolved' section does not match what these answers produce.",
        "It was edited by hand, or created by a different generator version. Delete the 'resolved' section to recompute it.",
      ]);
    }
  }
  return built;
}

export function serializeStoreConfig(config: StoreConfig): string {
  return JSON.stringify({ $schema: "https://oecom.dev/schemas/store-config.schema.json", ...config }, null, 2) + "\n";
}
