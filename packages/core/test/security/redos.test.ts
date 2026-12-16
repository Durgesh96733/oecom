import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import safeRegex from "safe-regex2";
import { repoRoot } from "../helpers.js";

/**
 * SR-B-08: every regular expression that touches untrusted input must be free of catastrophic
 * backtracking. Two layers:
 *  1. safe-regex2 (star-height heuristic) on every JSON Schema "pattern" and every regex literal in packages/core/src
 *  2. a timing check: each pattern is run against adversarial strings and must finish quickly
 */
function collectSchemaPatterns(): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (k === "pattern" && typeof x === "string") out.push(x);
        else walk(x);
      }
    }
  };
  for (const f of readdirSync(join(repoRoot, "schemas")).filter((f) => f.endsWith(".schema.json"))) {
    walk(JSON.parse(readFileSync(join(repoRoot, "schemas", f), "utf8")));
  }
  return out;
}

function collectSourceRegexes(): { file: string; source: string; flags: string }[] {
  const out: { file: string; source: string; flags: string }[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts")) {
        const text = readFileSync(p, "utf8");
        // Regex literals: '/' ... '/' flags, preceded by ( , = : [ ! & | ? { } ; or line start / return
        for (const m of text.matchAll(/(?<=[(,=:[!&|?{};]\s*|return\s+|^\s*)\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+)\/([dgimsuvy]*)/gm)) {
          out.push({ file: p.slice(repoRoot.length), source: m[1] ?? "", flags: m[2] ?? "" });
        }
      }
    }
  };
  walk(join(repoRoot, "packages/core/src"));
  return out;
}

/**
 * Patterns safe-regex2 flags (its star-height heuristic counts bounded `?` / `{n}` groups) that a
 * human reviewed as linear. Each needs a reason; the timing check below still runs on them.
 */
const REVIEWED: Record<string, string> = {
  "^tests/security/[a-z0-9-]+\\.test\\.ts(#[a-zA-Z0-9 _-]{1,100})?$": "single optional group, bounded, anchored",
  "^[a-z][a-z0-9]*(-[a-z0-9]+)*$": "each repetition must start with '-', which the inner class excludes: unambiguous",
  "^(@[a-z0-9-]{1,40}/)?create-[a-z0-9-]{1,40}$": "single optional group ending in '/', bounded",
  "^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.]{1,30})?$": "single optional group, bounded",
  "^[a-z]{2}(-[A-Z]{2})?$": "fixed-length optional group",
  "^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\\$|conout\\$)(\\..*)?$": "single optional tail, one quantifier",
  "\\b(?:it|test)(?:\\.each\\([^)]*\\))?\\s*\\(": "single optional group; [^)]* cannot overlap the closing ')'",
  "^[a-z][a-zA-Z0-9]{0,30}(?:\\.[a-z][a-zA-Z0-9]{0,30}){0,3}$": "repetitions delimited by '.', excluded from the inner class; bounded {0,3}",
};
const isSafe = (re: RegExp) => safeRegex(re) || Object.prototype.hasOwnProperty.call(REVIEWED, re.source.split("\\/").join("/"));

const ATTACKS = ["a" + "-a".repeat(3000) + "!", "a" + ".a".repeat(3000) + "!", "1.1.1-" + "a".repeat(5000), "a".repeat(5000) + "!", "/".repeat(5000) + "\0", "-".repeat(5000) + "$", "0".repeat(5000) + "x", " ".repeat(5000) + "(", ".".repeat(5000) + "/", "url(" + " ".repeat(5000)];

describe("ReDoS audit", () => {
  const schemaPatterns = collectSchemaPatterns();
  const sourceRegexes = collectSourceRegexes();

  it("finds the patterns it is supposed to audit", () => {
    expect(schemaPatterns.length).toBeGreaterThan(40);
    expect(sourceRegexes.length).toBeGreaterThan(30);
  });

  it.each(schemaPatterns.map((p) => [p]))("schema pattern %s is safe", (p) => {
    const re = new RegExp(p, "u");
    expect(isSafe(re)).toBe(true);
    for (const a of ATTACKS) {
      const t = performance.now();
      re.test(a);
      expect(performance.now() - t).toBeLessThan(50);
    }
  });

  it.each(sourceRegexes.map((r) => [`${r.file}: /${r.source}/${r.flags}`, r]))("%s is safe", (_label, r) => {
    let re: RegExp;
    try {
      re = new RegExp(r.source, r.flags.replace("g", ""));
    } catch {
      return; // not a regex literal (e.g. a division the scanner misread)
    }
    expect(isSafe(re)).toBe(true);
    for (const a of ATTACKS) {
      const t = performance.now();
      re.test(a);
      expect(performance.now() - t).toBeLessThan(50);
    }
  });
});
