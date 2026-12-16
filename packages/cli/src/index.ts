#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as p from "@clack/prompts";
import {
  buildStoreConfig, composeStore, ComposeError, ConfigError, installArgs, runPackageManager, CORE_QUESTIONS, createWritePlan, DEFAULT_ANSWERS, executeWritePlan, loadCatalog,
  loadStoreConfig, loadTemplateFromGitHub, loadTemplateFromPath, parseTemplateSpec, rankTemplates, resolveProfile, summarizeTemplate, TemplateError, terminalSafe, UnsafePathError, validateFollowUps, CONFIG_LIMITS,
  type Answers, type FollowUpValue, type ModuleManifest, type Question, type ResolvedProfile, type TemplateRef, type ValidatedTemplate,
} from "@oecom/core";
import { HELP, parseCliArgs, UsageError, type CliArgs } from "./args.js";

export const BUILTIN_TEMPLATES = ["atelier", "forge", "market"] as const;

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };

function modulesDir(): string {
  for (const rel of ["../modules/", "../../../modules/"]) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(dir)) return dir;
  }
  throw new Error("module catalog not found");
}

function templatesDir(): string {
  for (const rel of ["../templates/", "../../../templates/"]) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(dir)) return dir;
  }
  throw new Error("built-in templates not found");
}

/** Built-in templates go through exactly the same validation as custom ones (D4). */
async function loadBuiltin(id: string): Promise<ValidatedTemplate> {
  if (!(BUILTIN_TEMPLATES as readonly string[]).includes(id)) throw new TemplateError([`unknown built-in template "${id}" (available: ${BUILTIN_TEMPLATES.join(", ")})`]);
  const t = await loadTemplateFromPath(join(templatesDir(), id));
  if (t.manifest.id !== id) throw new TemplateError([`built-in template ${id} has id ${t.manifest.id}`]);
  return t;
}

/**
 * Loads the template a store.config.json names. Custom templates must still match the integrity
 * recorded when the store was first generated, so a changed folder or repo is refused.
 */
async function loadConfiguredTemplate(ref: TemplateRef): Promise<ValidatedTemplate> {
  if (ref.source === "builtin") return loadBuiltin(ref.id);
  const t = ref.source === "path" ? await loadTemplateFromPath(ref.localPath) : await loadTemplateFromGitHub({ owner: ref.repo.split("/")[0] ?? "", repo: ref.repo.split("/")[1] ?? "", commit: ref.commit });
  if (t.integrity !== ref.integrity) throw new TemplateError([`template ${ref.id} changed since this store was generated (integrity mismatch); review it and generate again`]);
  return t;
}

class Cancelled extends Error {}
const must = <T>(v: T): Exclude<T, symbol> => {
  if (p.isCancel(v)) throw new Cancelled();
  return v as Exclude<T, symbol>;
};

/* ---------------------------------------------------------------- interactive questionnaire */

async function askCore(): Promise<Answers> {
  const out: Record<string, unknown> = { followUps: {} };
  for (const q of CORE_QUESTIONS) {
    if (q.type === "multiselect") {
      out[q.id] = must(await p.multiselect({ message: q.prompt, options: q.options ?? [], initialValues: q.default as string[], required: true }));
    } else if (q.type === "select") {
      const v = must(await p.select({ message: q.prompt, options: q.options ?? [], initialValue: q.default as string }));
      if (q.id === "niche") out["niche"] = { preset: v };
      else out[q.id] = v;
    } else {
      const v = must(await p.text({ message: q.prompt, placeholder: "e.g. handmade leather goods", validate: (s) => ((s ?? "").length > (q.maxLength ?? 60) ? "Too long" : undefined) }));
      if (v.trim()) (out["niche"] as Record<string, unknown>)["label"] = v;
    }
  }
  return out as unknown as Answers;
}

async function askFollowUp(q: Question): Promise<FollowUpValue> {
  switch (q.type) {
    case "confirm":
      return must(await p.confirm({ message: q.prompt, initialValue: q.default === true }));
    case "select":
      return must(await p.select({ message: q.prompt, options: q.options ?? [], initialValue: q.default as string }));
    case "multiselect":
      return must(await p.multiselect({ message: q.prompt, options: q.options ?? [], initialValues: q.default as string[], required: true }));
    case "integer": {
      const { min = 0, max = 0 } = q.integer ?? {};
      const v = must(await p.text({
        message: `${q.prompt} (${min}–${max})`,
        initialValue: String(q.default),
        validate: (s) => (/^-?\d{1,10}$/.test(s ?? "") && Number(s) >= min && Number(s) <= max ? undefined : `Enter a whole number from ${min} to ${max}`),
      }));
      return Number(v);
    }
    case "text":
      return must(await p.text({ message: q.prompt, initialValue: String(q.default) }));
  }
}

async function interactiveAnswers(catalog: readonly ModuleManifest[]): Promise<{ answers: Answers; profile: ResolvedProfile }> {
  for (;;) {
    const core = await askCore();
    const profile = resolveProfile(core, catalog);
    if (!profile.ok) {
      p.log.error(terminalSafe(profile.errors.map((e) => e.message).join("\n")));
      p.log.info("Let's try that again.");
      continue;
    }
    const followUps: Record<string, FollowUpValue> = {};
    for (const q of profile.followUps) followUps[q.id] = await askFollowUp(q);
    const answers = { ...(profile.answers as Answers), followUps };
    const check = validateFollowUps(profile.followUps, followUps);
    if (check.errors.length) {
      p.log.error(terminalSafe(check.errors.map((e) => e.message).join("\n")));
      continue;
    }
    return { answers, profile };
  }
}

/* ---------------------------------------------------------------- template */

async function resolveTemplate(spec: string | undefined, args: CliArgs, interactive: boolean, answers: Answers): Promise<{ ref: TemplateRef; template: ValidatedTemplate }> {
  if (!spec) {
    const ranked = rankTemplates(await Promise.all(BUILTIN_TEMPLATES.map((id) => loadBuiltin(id))), answers);
    const best = ranked[0] as ValidatedTemplate;
    if (!interactive) return { ref: { source: "builtin", id: best.manifest.id }, template: best };
    const id = must(await p.select({ message: "Choose a look (template)", initialValue: best.manifest.id, options: ranked.map((t, i) => ({ value: t.manifest.id, label: t.manifest.name + (i === 0 ? " (recommended)" : ""), hint: t.manifest.description })) }));
    const chosen = ranked.find((t) => t.manifest.id === id) as ValidatedTemplate;
    return { ref: { source: "builtin", id: chosen.manifest.id }, template: chosen };
  }
  const parsed = parseTemplateSpec(spec);
  if (parsed.source === "builtin") return { ref: parsed, template: await loadBuiltin(parsed.id) };
  const t = parsed.source === "path" ? await loadTemplateFromPath(parsed.localPath) : await loadTemplateFromGitHub(parsed);
  p.note(summarizeTemplate(t), "Custom template — review before use");
  if (interactive) {
    const ok = must(await p.confirm({ message: "Use this template? It contains only styles, fonts and images (no code).", initialValue: false }));
    if (!ok) throw new Cancelled();
  } else if (!args.trustTemplate) {
    throw new TemplateError(["custom templates need --trust-template when running non-interactively (SR-B-05)"]);
  }
  const ref: TemplateRef = parsed.source === "path"
    ? { source: "path", id: t.manifest.id, localPath: resolve(parsed.localPath), integrity: t.integrity }
    : { source: "github", id: t.manifest.id, repo: `${parsed.owner}/${parsed.repo}`, commit: parsed.commit, integrity: t.integrity };
  return { ref, template: t };
}

/* ---------------------------------------------------------------- summary */

function describePlan(profile: ResolvedProfile): string {
  const lines = [
    `Modules:  ${profile.modules.map((m) => (m.status === "stub" ? `${m.id}*` : m.id)).join(", ")}`,
    `Checkout: ${profile.checkout.map((s) => s.id + (s.terminal ? " (ends here for quotes)" : "")).join(" → ")}`,
    `Security: ${profile.securityProfile.controls.length} controls required by this profile`,
  ];
  if (profile.modules.some((m) => m.status === "stub")) lines.push("* planned module — generated in a later release");
  for (const w of profile.warnings) if (!w.id.startsWith("W-STUB-")) lines.push(`⚠ ${w.message}`);
  return lines.join("\n");
}

/* ---------------------------------------------------------------- dev environment */

function devEnv(extraSecrets: readonly string[]): string {
  return [
    "# Development settings created by create-oecom-store. Never commit this file.",
    "APP_ENV=development",
    "APP_URL=http://localhost:3000",
    "DATABASE_URL=file:./dev.db",
    `AUTH_SECRET=${randomBytes(32).toString("base64url")}`,
    "PAYMENT_PROVIDER=test",
    "EMAIL_PROVIDER=console",
    "TRUST_PROXY=false",
    "HIBP_CHECK=true",
    ...extraSecrets.map((name) => `${name}=${randomBytes(32).toString("base64url")}`),
    "",
  ].join("\n");
}

/* ---------------------------------------------------------------- main */

export async function main(argv: readonly string[]): Promise<number> {
  let args: CliArgs;
  try {
    args = parseCliArgs(argv);
  } catch (e) {
    console.error(terminalSafe(e instanceof Error ? e.message : String(e)));
    console.error(HELP);
    return 2;
  }
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (args.version) {
    console.log(pkg.version);
    return 0;
  }
  const interactive = !args.yes && !args.config;
  if (interactive && !(process.stdin.isTTY && process.stdout.isTTY)) {
    console.error("No terminal detected. Use --yes or --config <file> to run non-interactively.");
    return 2;
  }

  try {
    const catalog = await loadCatalog(modulesDir());
    p.intro(`create-oecom-store ${pkg.version}`);

    let config;
    let profile: ResolvedProfile;
    let template: ValidatedTemplate;
    if (args.config) {
      const file = resolve(args.config);
      const st = statSync(file, { throwIfNoEntry: false });
      if (!st?.isFile()) throw new ConfigError([`${args.config} is not a file`]);
      if (st.size > CONFIG_LIMITS.maxBytes) throw new ConfigError([`${args.config} is larger than ${CONFIG_LIMITS.maxBytes} bytes`]);
      ({ config, profile } = loadStoreConfig(readFileSync(file), catalog));
      if (args.projectName && args.projectName !== config.project.name) throw new ConfigError(["project name on the command line differs from the config file"]);
      template = await loadConfiguredTemplate(config.template);
    } else {
      const name =
        args.projectName ??
        (interactive
          ? must(await p.text({ message: "Project name", initialValue: "my-store", validate: (s) => (/^[a-z][a-z0-9-]{0,49}$/.test(s ?? "") ? undefined : "lowercase letters, digits and dashes") }))
          : "my-store");
      const answers = interactive ? (await interactiveAnswers(catalog)).answers : DEFAULT_ANSWERS;
      const chosen = await resolveTemplate(args.template, args, interactive, answers);
      template = chosen.template;
      ({ config, profile } = buildStoreConfig({
        generatorVersion: pkg.version,
        project: { name, displayName: name.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), packageManager: "pnpm" },
        answers,
        template: chosen.ref,
        catalog,
      }));
    }

    p.note(describePlan(profile), "Your store");
    const target = resolve(process.cwd(), config.project.name);
    const files = await composeStore({ config, profile, catalog, modulesDir: modulesDir(), generatorVersion: pkg.version, template });
    // A development-only .env with a fresh random secret. It is gitignored and never shipped.
    const moduleSecrets = catalog
      .filter((m) => m.status === "stable" && profile.modules.some((x) => x.id === m.id))
      .flatMap((m) => m.contributes.env.filter((e) => e.validator === "secret-32" && e.name !== "AUTH_SECRET").map((e) => e.name));
    files.push({ path: ".env", content: devEnv([...new Set(moduleSecrets)]) });
    const plan = createWritePlan(target, files);
    if (args.dryRun) {
      p.outro(`Dry run: would create ${plan.files.length} files (${(plan.totalBytes / 1024).toFixed(0)} KiB) in ${target}. Nothing was written.`);
      return 0;
    }
    await executeWritePlan(plan);
    p.log.success(`Created ${plan.files.length} files in ${config.project.name}/`);

    const install = !args.skipInstall && (interactive ? must(await p.confirm({ message: "Install dependencies now? (install scripts stay disabled)", initialValue: true })) : true);
    const steps: string[][] = [installArgs("pnpm", { allowScripts: false }), ["exec", "prisma", "generate"], ["exec", "prisma", "db", "push"], ["exec", "tsx", "prisma/seed.ts"]];
    if (install) {
      for (const a of steps) {
        const s = p.spinner();
        s.start(`pnpm ${a.join(" ")}`);
        const r = await runPackageManager("pnpm", a, target, { allowScripts: false }).catch((err: unknown) => {
          s.stop(`pnpm ${a.join(" ")} failed`);
          throw err;
        });
        s.stop(r.ran ? `pnpm ${a.join(" ")}` : `Run this yourself: ${r.display}`);
        if (!r.ran) break;
      }
    }
    p.outro([`Your store is in ./${config.project.name}`, "", `  cd ${config.project.name}`, ...(install ? [] : steps.map((a) => `  pnpm ${a.join(" ")}`)), "  pnpm dev", "", "Read SECURITY.md and docs/PRE-LAUNCH-CHECKLIST.md before going live."].join("\n"));
    return 0;
  } catch (e) {
    if (e instanceof Cancelled) {
      p.cancel("Cancelled. Nothing was written.");
      return 130;
    }
    if (e instanceof ConfigError || e instanceof TemplateError || e instanceof ComposeError) {
      p.log.error(terminalSafe(e.problems.join("\n")));
      return 1;
    }
    if (e instanceof UnsafePathError || e instanceof UsageError) {
      p.log.error(terminalSafe(e.message));
      return 1;
    }
    // Generic message: no stack traces for users; set OECOM_DEBUG=1 to see details.
    p.log.error("Something went wrong. Nothing else was changed.");
    if (process.env["OECOM_DEBUG"] === "1") console.error(e);
    return 1;
  }
}

// npx / npm create run the CLI through a symlink in node_modules/.bin: compare real paths (RT-35).
const isEntry = (() => {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(arg));
  } catch {
    return false;
  }
})();
if (isEntry) {
  main(process.argv.slice(2)).then((code) => process.exit(code), () => process.exit(1));
}
