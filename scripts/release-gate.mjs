#!/usr/bin/env node
/**
 * Release gate: run by .github/workflows/release.yml before publishing.
 * - the tag (vX.Y.Z) matches both package versions
 * - CHANGELOG.md mentions the version (or has an "Unreleased" section being released)
 * - only the stubs allowed for this release remain (decision D18: marketplace, print-on-demand)
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const tag = (process.argv[2] ?? "").replace(/^v/, "");
const problems = [];
const [core, pre] = tag.split(/-(.*)/s);
if (!/^\d+\.\d+\.\d+$/.test(core ?? "") || (pre !== undefined && !/^[0-9A-Za-z.-]+$/.test(pre))) problems.push(`tag "${process.argv[2] ?? ""}" is not vX.Y.Z`);
for (const p of ["packages/core/package.json", "packages/cli/package.json"]) {
  const v = JSON.parse(await readFile(join(root, p), "utf8")).version;
  if (v !== tag) problems.push(`${p} has version ${v}, tag is ${tag}`);
}
const changelog = await readFile(join(root, "CHANGELOG.md"), "utf8");
if (!changelog.includes(tag) && !/^## Unreleased/m.test(changelog)) problems.push(`CHANGELOG.md has no entry for ${tag}`);
const ALLOWED_STUBS = new Set(["marketplace", "print-on-demand"]);
for (const d of await readdir(join(root, "modules"), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const m = JSON.parse(await readFile(join(root, "modules", d.name, "module.json"), "utf8"));
  if (m.status === "stub" && !ALLOWED_STUBS.has(m.id)) problems.push(`module ${m.id} is still a stub`);
}
if (problems.length) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
console.log(`release gate passed for ${tag}`);
