// SR-C-09: every inline scanner suppression must have a row in docs/security/accepted-risks.md
// written as `suppress:<file>:<rule>`. Unjustified suppressions fail the build.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const register = readFileSync(join(root, "docs/security/accepted-risks.md"), "utf8");
const SKIP = new Set(["node_modules", ".git", "dist", "coverage"]);
const MARKERS = [/eslint-disable(?:-next-line|-line)?\s+([\w@/-]+)/g, /nosemgrep(?::\s*([\w.-]+))?/g, /gitleaks:allow/g, /trivy:ignore:([\w-]+)/g, /@ts-ignore|@ts-expect-error/g];
const bad = [];
function walk(dir) {
  for (const f of readdirSync(dir)) {
    if (SKIP.has(f)) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(ts|tsx|js|mjs|cjs|ya?ml)$/.test(f) || p.endsWith("check-suppressions.mjs")) continue;
    const rel = relative(root, p).split("\\").join("/");
    readFileSync(p, "utf8").split("\n").forEach((line, n) => {
      for (const re of MARKERS) for (const m of line.matchAll(re)) {
        const rule = m[1] ?? m[0];
        if (!register.includes(`suppress:${rel}:${rule}`)) bad.push(`${rel}:${n + 1} ${m[0]} has no accepted-risks.md entry "suppress:${rel}:${rule}"`);
      }
    });
  }
}
walk(root);
// ZAP rule downgrades (security/zap/rules.tsv) need a register entry too.
for (const line of readFileSync(join(root, "security/zap/rules.tsv"), "utf8").split("\n")) {
  const m = /^(\d+)\t(IGNORE|WARN)\b/.exec(line);
  if (m && !register.includes(`suppress:zap:${m[1]}`)) bad.push(`security/zap/rules.tsv: rule ${m[1]} downgraded to ${m[2]} without accepted-risks.md entry "suppress:zap:${m[1]}"`);
}
for (const b of bad) console.error("✗ " + b);
console.log(`${bad.length} unjustified suppression(s)`);
process.exit(bad.length ? 1 : 0);
