import { describe, expect, it } from "vitest";
import { checkCatalog, type ModuleFiles, type ModuleManifest } from "../../src/index.js";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { modulesDir, realCatalog } from "../helpers.js";

const catalog = await realCatalog();
// Fixture: a stub-shaped manifest with a checkout step, a question and a signed webhook route
// (based on the real subscriptions manifest, which no longer has its own webhook or step — D15).
const subs = ((): ModuleManifest => {
  const m = structuredClone(catalog.find((x) => x.id === "subscriptions") as ModuleManifest);
  m.status = "stub";
  m.contributes.checkoutSteps = [{ id: "plan-select", order: 15, component: "components/checkout/PlanSelect.tsx", serverHandler: "server/checkout/plan-select.ts", when: "cart-has-subscription" }];
  m.contributes.routes = [...m.contributes.routes, { path: "/api/webhooks/subscriptions", kind: "webhook", access: "signed-webhook", methods: ["POST"], rateLimit: "standard" }];
  return m;
})();
const noFiles: ModuleFiles = { exists: () => false, read: () => null, glob: () => [] };
const risks = catalog.map((m) => `module:${m.id}`).join("\n");
const checks = (issues: ReturnType<typeof checkCatalog>) => issues.map((i) => i.check);
const clone = (over: Partial<ModuleManifest>): ModuleManifest => ({ ...structuredClone(subs), ...over });

describe("semantic manifest checks (docs/phase-0 §3.2)", () => {
  it("the real catalog passes against the real files and accepted-risk register", () => {
    const real: ModuleFiles = {
      exists: (id, p) => existsSync(join(modulesDir, id, p)),
      read: (id, p) => (existsSync(join(modulesDir, id, p)) ? readFileSync(join(modulesDir, id, p), "utf8") : null),
      glob: (id, pattern) => {
        const dir = join(modulesDir, id, posix.dirname(pattern));
        const [pre = "", post = ""] = posix.basename(pattern).split("*");
        return existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith(pre) && f.endsWith(post)).map((f) => posix.join(posix.dirname(pattern), f)) : [];
      },
    };
    const register = readFileSync(join(modulesDir, "..", "docs", "security", "accepted-risks.md"), "utf8");
    expect(checkCatalog(catalog, real, register)).toEqual([]);
  });

  it("a stable module without threat model or tests fails", () => {
    const issues = checkCatalog([clone({ status: "stable" })], noFiles, "");
    expect(checks(issues)).toEqual(expect.arrayContaining(["threat-model", "abuse-case-test", "security-tests"]));
  });

  it("a stable module with a complete threat model and real tests passes", () => {
    const tm = "# T\n## Spoofing\n## Tampering\n## Repudiation\n## Information disclosure\n## Denial of service\n## Elevation of privilege\n";
    const files: ModuleFiles = {
      exists: () => true,
      read: (_id, p) => (p.endsWith(".md") ? tm : "it('works', () => {})"),
      glob: () => ["tests/security/subscriptions-idor.test.ts"],
    };
    expect(checkCatalog([clone({ status: "stable" })], files, "")).toEqual([]);
  });

  it("threat model missing a STRIDE heading fails", () => {
    const files: ModuleFiles = { exists: () => true, read: (_i, p) => (p.endsWith(".md") ? "## Spoofing\n## Tampering" : "test('x', () => {})"), glob: () => ["a.test.ts"] };
    expect(checks(checkCatalog([clone({ status: "stable" })], files, ""))).toContain("threat-model");
  });

  it("test files without any test() fail", () => {
    const files: ModuleFiles = { exists: () => true, read: (_i, p) => (p.endsWith(".md") ? "" : "// TODO"), glob: () => ["a.test.ts"] };
    expect(checkCatalog([clone({ status: "stable" })], files, "").some((i) => i.message.includes("contains no tests"))).toBe(true);
  });

  it("stub without accepted-risk entry fails", () => {
    expect(checks(checkCatalog([clone({})], noFiles, ""))).toContain("stub-accepted-risk");
  });

  it("webhook route without the webhook control set fails", () => {
    const m = clone({});
    m.security.requiredControls = m.security.requiredControls.filter((c) => c !== "webhook-replay-window");
    m.security.abuseCases = m.security.abuseCases.filter((a) => !a.mitigatedBy.includes("webhook-replay-window"));
    expect(checks(checkCatalog([m], noFiles, risks))).toContain("webhook-controls");
  });

  it("parameterised route without a policy resource fails", () => {
    const m = clone({});
    m.contributes.routes = [{ path: "/api/things/[id]", kind: "api", access: "customer", methods: ["GET"] }];
    expect(checks(checkCatalog([m], noFiles, risks))).toContain("route-resource");
  });

  it("abuse case mitigated by a control the module does not require fails", () => {
    const m = clone({});
    m.security.abuseCases[0]!.mitigatedBy = ["ssrf-guard"];
    expect(checks(checkCatalog([m], noFiles, risks))).toContain("abuse-case-controls");
  });

  it("negating module activation is refused (would be order-dependent)", () => {
    expect(checks(checkCatalog([clone({ activatesWhen: { not: { module: ["core"] } } })], noFiles, risks))).toContain("condition-not-module");
  });

  it("requires cycles and unknown references fail", () => {
    const a = clone({ id: "a", requires: ["b"] });
    const b = clone({ id: "b", requires: ["a"], contributes: { ...structuredClone(subs.contributes), checkoutSteps: [] } });
    b.questions = [];
    const issues = checkCatalog([a, b, clone({ id: "c", requires: ["ghost"], questions: [], contributes: { ...structuredClone(subs.contributes), checkoutSteps: [] } })], noFiles, "module:a module:b module:c");
    expect(checks(issues)).toEqual(expect.arrayContaining(["requires-cycle", "requires"]));
  });

  it("duplicate checkout order and question ids across the catalog fail", () => {
    const a = clone({ id: "a" });
    const b = clone({ id: "b" });
    expect(checks(checkCatalog([a, b], noFiles, "module:a module:b"))).toEqual(expect.arrayContaining(["checkout-order", "checkout-step", "question-id"]));
  });
});
