#!/usr/bin/env node
/**
 * Writes docs/MODULES.md from the module manifests (modules/<id>/module.json).
 *   node scripts/gen-module-docs.mjs          # write
 *   node scripts/gen-module-docs.mjs --check  # CI: fail if the file is out of date
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ids = (await readdir(join(root, "modules"), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const mods = [];
for (const id of ids) mods.push(JSON.parse(await readFile(join(root, "modules", id, "module.json"), "utf8")));

const when = (w) => typeof w === "string" ? w :
  Object.entries(w ?? {}).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : JSON.stringify(v)}`).join("; ") || "always";
const esc = (s) => String(s).replace(/\|/g, "\\|");
const lines = [
  "# Modules",
  "",
  "Generated from `modules/*/module.json` by `scripts/gen-module-docs.mjs`. Do not edit by hand.",
  "",
  "| Module | Kind | Status | Active when | Requires | What it adds |",
  "|---|---|---|---|---|---|",
  ...mods.map((m) => `| \`${m.id}\` | ${m.kind} | ${m.status} | ${esc(when(m.activatesWhen))} | ${(m.requires ?? []).map((r) => `\`${r}\``).join(", ") || "—"} | ${esc(m.description)} |`),
  "",
  "## Security per module",
  "",
  "Every stable module has a threat model (`modules/<id>/docs/threats/`) written before its code, and",
  "abuse cases mapped to security tests that run in every generated store that includes it.",
  "",
  "| Module | Threat model | Abuse cases → tests |",
  "|---|---|---|",
  ...mods.map((m) => `| \`${m.id}\` | ${m.status === "stable" ? `\`modules/${m.id}/${m.security.threatModel}\`` : "— (stub)"} | ${(m.security?.abuseCases ?? []).map((a) => `${a.id} → \`${a.test.split("/").pop()}\``).join("<br>") || "—"} |`),
  "",
  "## Setup questions added by modules",
  "",
  "| Module | Question | Default |",
  "|---|---|---|",
  ...mods.flatMap((m) => (m.questions ?? []).map((q) => `| \`${m.id}\` | ${esc(q.prompt)} | ${esc(JSON.stringify(q.default))} |`)),
  "",
];
const out = lines.join("\n");
const target = join(root, "docs", "MODULES.md");
if (process.argv.includes("--check")) {
  const current = await readFile(target, "utf8").catch(() => "");
  if (current !== out) {
    console.error("docs/MODULES.md is out of date: run node scripts/gen-module-docs.mjs");
    process.exit(1);
  }
  console.log("docs/MODULES.md is up to date");
} else {
  await writeFile(target, out);
  console.log(`wrote docs/MODULES.md (${mods.length} modules)`);
}
