// Proves the custom Semgrep rules still fire: every line after a "ruleid: X" annotation must be
// reported for rule X, and lines after "ok: X" must not be. Dev/CI tooling only.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const fixture = "security/semgrep/oecom.rules-test.ts";
const lines = readFileSync(fixture, "utf8").split("\n");
const expect = [], forbid = [];
lines.forEach((l, i) => {
  const m = /^\/\/ (ruleid|ok): ([\w-]+)$/.exec(l.trim());
  if (m) (m[1] === "ruleid" ? expect : forbid).push(`${i + 2}:${m[2]}`);
});
const out = JSON.parse(execFileSync("semgrep", ["scan", "--config", "security/semgrep/oecom.yml", "--metrics=off", "--disable-version-check", "--json", "--quiet", fixture], { encoding: "utf8", maxBuffer: 1 << 26 }));
const got = new Set(out.results.map((r) => `${r.start.line}:${r.check_id.split(".").pop()}`));
const missing = expect.filter((k) => !got.has(k));
const wrong = forbid.filter((k) => got.has(k));
for (const k of missing) console.error(`✗ expected finding not reported: line ${k}`);
for (const k of wrong) console.error(`✗ false positive: line ${k}`);
console.log(`${expect.length} expected hits, ${forbid.length} ok cases, ${missing.length + wrong.length} problems`);
process.exit(missing.length + wrong.length ? 1 : 0);
