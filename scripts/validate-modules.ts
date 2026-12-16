/**
 * CI gate SR-C-10: every modules/<id>/module.json passes the JSON Schema and the semantic checks.
 * Exit code 1 on any problem.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { checkCatalog, loadCatalog, type ModuleFiles } from "../packages/core/src/index.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const modulesDir = join(root, "modules");

function globOne(dir: string, pattern: string): string[] {
  const d = posix.dirname(pattern);
  const base = posix.basename(pattern);
  const abs = join(dir, d);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) return [];
  const [pre = "", post = ""] = base.split("*");
  return readdirSync(abs)
    .filter((f) => (base.includes("*") ? f.startsWith(pre) && f.endsWith(post) : f === base))
    .map((f) => posix.join(d, f));
}

const files: ModuleFiles = {
  exists: (id, rel) => existsSync(join(modulesDir, id, rel)),
  read: (id, rel) => (existsSync(join(modulesDir, id, rel)) ? readFileSync(join(modulesDir, id, rel), "utf8") : null),
  glob: (id, pattern) => globOne(join(modulesDir, id), pattern),
};

const catalog = await loadCatalog(modulesDir);
const risks = readFileSync(join(root, "docs/security/accepted-risks.md"), "utf8");
const issues = checkCatalog(catalog, files, risks);
for (const i of issues) console.error(`✗ ${i.module} [${i.check}] ${i.message}`);
const stubs = catalog.filter((m) => m.status === "stub").map((m) => m.id);
console.log(`${catalog.length} modules checked, ${issues.length} problems. Stubs: ${stubs.length ? stubs.join(", ") : "none"}`);
process.exit(issues.length ? 1 : 0);
