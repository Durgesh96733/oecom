import { conditionDepth, MAX_CONDITION_DEPTH } from "../resolve/condition.js";
import type { Condition, ModuleManifest } from "./types.js";

/** File access is injected so the checks stay pure and testable. Paths are relative to the module folder. */
export interface ModuleFiles {
  exists(moduleId: string, relPath: string): boolean;
  read(moduleId: string, relPath: string): string | null;
  /** Expands a glob like tests/security/subscriptions-*.test.ts to existing relative paths. */
  glob(moduleId: string, pattern: string): string[];
}

export interface SemanticIssue {
  module: string;
  check: string;
  message: string;
}

const STRIDE_HEADINGS: readonly [string, RegExp][] = [
  ["Spoofing", /^#+\s*Spoofing/im],
  ["Tampering", /^#+\s*Tampering/im],
  ["Repudiation", /^#+\s*Repudiation/im],
  ["Information disclosure", /^#+\s*Information disclosure/im],
  ["Denial of service", /^#+\s*Denial of service/im],
  ["Elevation of privilege", /^#+\s*Elevation of privilege/im],
];
const WEBHOOK_CONTROLS = ["webhook-signature-verify", "webhook-replay-window", "webhook-idempotency"];
const TEST_CALL_RE = /\b(?:it|test)(?:\.each\([^)]*\))?\s*\(/;

function notModule(cond: Condition, underNot = false): boolean {
  if (cond === "always" || typeof cond !== "object") return false;
  if ("module" in cond) return underNot;
  if ("anyOf" in cond) return cond.anyOf.some((c) => notModule(c, underNot));
  if ("allOf" in cond) return cond.allOf.some((c) => notModule(c, underNot));
  if ("not" in cond) return notModule(cond.not, true);
  return false;
}

/**
 * Cross-file rules JSON Schema cannot express (docs/phase-0/README.md §3.2).
 * Stable modules must have a real threat model and real tests. Stub modules may defer those,
 * but only with an entry in docs/security/accepted-risks.md. The release gate (Phase 5)
 * additionally refuses stubs for modules required in v0.1.
 */
export function checkCatalog(catalog: readonly ModuleManifest[], files: ModuleFiles, acceptedRisksMd: string): SemanticIssue[] {
  const issues: SemanticIssue[] = [];
  const add = (module: string, check: string, message: string) => issues.push({ module, check, message });
  const ids = new Set<string>();
  for (const m of catalog) {
    if (ids.has(m.id)) add(m.id, "unique-id", "duplicate module id");
    ids.add(m.id);
  }

  const questionOwners = new Map<string, string>();
  for (const m of catalog) {
    const sec = m.security;
    // 1 + 2: threat model and tests exist (stable only)
    if (m.status === "stable") {
      const tm = files.read(m.id, sec.threatModel);
      if (tm === null) add(m.id, "threat-model", `threat model ${sec.threatModel} is missing`);
      else for (const [h, re] of STRIDE_HEADINGS) if (!re.test(tm)) add(m.id, "threat-model", `threat model lacks a "${h}" heading`);
      for (const ac of sec.abuseCases) {
        const file = ac.test.split("#")[0] ?? "";
        if (!files.exists(m.id, file)) add(m.id, "abuse-case-test", `${ac.id}: test file ${file} is missing`);
      }
      for (const pattern of sec.securityTests) {
        const matches = files.glob(m.id, pattern);
        if (matches.length === 0) add(m.id, "security-tests", `no files match ${pattern}`);
        for (const f of matches) if (!TEST_CALL_RE.test(files.read(m.id, f) ?? "")) add(m.id, "security-tests", `${f} contains no tests`);
      }
    } else if (!acceptedRisksMd.includes(`module:${m.id}`)) {
      // 8: stubs must be listed in the accepted-risk register
      add(m.id, "stub-accepted-risk", `stub module needs an entry "module:${m.id}" in docs/security/accepted-risks.md`);
    }
    // 3: webhook routes need the full webhook control set
    if (m.contributes.routes.some((r) => r.kind === "webhook")) {
      for (const c of WEBHOOK_CONTROLS) if (!sec.requiredControls.includes(c)) add(m.id, "webhook-controls", `webhook route requires control ${c}`);
    }
    // 4: parameterised routes must name a policy resource (object-level authz)
    for (const r of m.contributes.routes) {
      if (/\[[^\]]+\]/.test(r.path) && !r.resource && r.access !== "public") add(m.id, "route-resource", `${r.path} has a parameter but no "resource" for object-level authorization`);
    }
    // abuse-case controls must be required by the module itself
    for (const ac of sec.abuseCases) {
      for (const c of ac.mitigatedBy) if (!sec.requiredControls.includes(c)) add(m.id, "abuse-case-controls", `${ac.id} is mitigated by ${c}, which is not in requiredControls`);
    }
    // 5: references
    for (const r of m.requires) if (!catalog.some((x) => x.id === r)) add(m.id, "requires", `requires unknown module ${r}`);
    for (const c of m.conflictsWith) if (!catalog.some((x) => x.id === c.module)) add(m.id, "conflicts", `conflicts with unknown module ${c.module}`);
    // 7: condition depth, and no `not: { module }` (would make activation order-dependent)
    const conds: Condition[] = [m.activatesWhen, ...(m.questions ?? []).flatMap((q) => (q.askWhen ? [q.askWhen] : []))];
    for (const c of conds) {
      if (conditionDepth(c) > MAX_CONDITION_DEPTH) add(m.id, "condition-depth", `condition deeper than ${MAX_CONDITION_DEPTH}`);
      if (notModule(c)) add(m.id, "condition-not-module", "conditions may not negate module activation");
    }
    // question ids unique across the catalog
    for (const q of m.questions ?? []) {
      const owner = questionOwners.get(q.id);
      if (owner) add(m.id, "question-id", `question "${q.id}" already declared by ${owner}`);
      questionOwners.set(q.id, m.id);
    }
  }

  // 5b: requires cycles
  const graph = new Map(catalog.map((m) => [m.id, m.requires]));
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, stack: string[]): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      add(id, "requires-cycle", `requires cycle: ${[...stack, id].join(" -> ")}`);
      return;
    }
    state.set(id, 1);
    for (const r of graph.get(id) ?? []) visit(r, [...stack, id]);
    state.set(id, 2);
  };
  for (const id of [...graph.keys()].sort()) visit(id, []);

  // 6: checkout orders and step ids unique across the whole catalog (simplest rule that can't collide later)
  const orders = new Map<number, string>();
  const steps = new Map<string, string>();
  for (const m of catalog) {
    for (const s of m.contributes.checkoutSteps) {
      const o = orders.get(s.order);
      if (o) add(m.id, "checkout-order", `order ${s.order} already used by ${o}`);
      orders.set(s.order, m.id);
      const st = steps.get(s.id);
      if (st) add(m.id, "checkout-step", `step "${s.id}" already defined by ${st}`);
      steps.set(s.id, m.id);
    }
  }
  return issues.sort((a, b) => (a.module + a.check < b.module + b.check ? -1 : 1));
}
