import { answersSchema, type Answers } from "../config/answers.js";
import type { CheckoutStep, ModuleManifest, Question } from "../manifest/types.js";
import { ConditionError, evaluateCondition } from "./condition.js";
import { COMBINATION_RULES } from "./rules.js";

export interface Diagnostic {
  /** Stable id, e.g. R-WHOLESALE-NEEDS-B2B or W-STUB-MARKETPLACE. */
  id: string;
  message: string;
}

export interface ConflictReport {
  a: string;
  b: string;
  reason: string;
  resolution: "reject" | "prefer-self" | "prefer-other";
  dropped?: string;
}

export interface ResolvedProfile {
  ok: boolean;
  answers: Answers | null;
  modules: { id: string; version: string; status: "stable" | "stub" }[];
  conflicts: ConflictReport[];
  warnings: Diagnostic[];
  errors: Diagnostic[];
  followUps: (Question & { module: string })[];
  checkout: (CheckoutStep & { module: string })[];
  securityProfile: { controls: string[] };
}

const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sorted = (xs: Iterable<string>) => [...xs].sort();

function empty(errors: Diagnostic[], answers: Answers | null = null): ResolvedProfile {
  return { ok: false, answers, modules: [], conflicts: [], warnings: [], errors, followUps: [], checkout: [], securityProfile: { controls: [] } };
}

/**
 * Pure and deterministic: same (answers, catalog) => same output, independent of catalog order.
 * Never throws for bad input; every problem becomes an error diagnostic.
 *
 * Steps: validate answers -> global combination rules -> activation to a fixpoint (monotonic) ->
 * pairwise conflicts -> requirement re-check -> slot/order collisions -> follow-ups -> security profile.
 */
export function resolveProfile(rawAnswers: unknown, catalogIn: readonly ModuleManifest[]): ResolvedProfile {
  const parsed = answersSchema.safeParse(rawAnswers);
  if (!parsed.success) {
    return empty(
      parsed.error.issues.map((i) => ({ id: "E-INVALID-ANSWERS", message: `${i.path.join(".") || "answers"}: ${i.message}` })),
    );
  }
  const answers = parsed.data;
  const catalog = [...catalogIn].sort(byId);
  const byIdMap = new Map<string, ModuleManifest>();
  const errors: Diagnostic[] = [];
  const warnings: Diagnostic[] = [];
  for (const m of catalog) {
    if (byIdMap.has(m.id)) errors.push({ id: "E-DUPLICATE-MODULE", message: `module "${m.id}" is defined twice` });
    byIdMap.set(m.id, m);
  }
  if (errors.length) return empty(errors, answers);

  // 1. Global combination rules
  try {
    for (const rule of COMBINATION_RULES) {
      if (!evaluateCondition(rule.when, { answers, active: new Set() })) continue;
      (rule.kind === "reject" ? errors : warnings).push({ id: rule.id, message: rule.message });
    }
  } catch (e) {
    return empty([{ id: "E-RULE", message: e instanceof Error ? e.message : "rule evaluation failed" }], answers);
  }
  if (errors.length) return { ...empty(errors, answers), warnings };

  // 2. Activation to a fixpoint. Monotonic: modules are only added, never removed, here.
  //    (The semantic validator forbids `not: { module }`, which would make this order-dependent.)
  const active = new Set<string>();
  try {
    for (let round = 0; round <= catalog.length; round++) {
      let changed = false;
      for (const m of catalog) {
        if (!active.has(m.id) && evaluateCondition(m.activatesWhen, { answers, active })) {
          active.add(m.id);
          changed = true;
        }
      }
      for (const id of sorted(active)) {
        for (const req of byIdMap.get(id)?.requires ?? []) {
          if (!byIdMap.has(req)) {
            errors.push({ id: "E-UNKNOWN-REQUIREMENT", message: `module "${id}" requires unknown module "${req}"` });
          } else if (!active.has(req)) {
            active.add(req);
            changed = true;
          }
        }
      }
      if (errors.length) return { ...empty(errors, answers), warnings };
      if (!changed) break;
    }
  } catch (e) {
    const msg = e instanceof ConditionError ? e.message : "activation failed";
    return { ...empty([{ id: "E-CONDITION", message: msg }], answers), warnings };
  }

  // 3. Pairwise conflicts (both directions), never silent.
  const conflicts: ConflictReport[] = [];
  const dropped = new Set<string>();
  for (const id of sorted(active)) {
    for (const c of byIdMap.get(id)?.conflictsWith ?? []) {
      if (!active.has(c.module) || dropped.has(id) || dropped.has(c.module)) continue;
      const report: ConflictReport = { a: id, b: c.module, reason: c.reason, resolution: c.resolution };
      if (c.resolution === "reject") {
        errors.push({ id: "E-MODULE-CONFLICT", message: `${id} conflicts with ${c.module}: ${c.reason}` });
      } else {
        const loser = c.resolution === "prefer-self" ? c.module : id;
        dropped.add(loser);
        report.dropped = loser;
        warnings.push({ id: `W-CONFLICT-DROPPED-${loser.toUpperCase()}`.slice(0, 42), message: `${loser} was removed: ${c.reason}` });
      }
      conflicts.push(report);
    }
  }
  for (const d of dropped) active.delete(d);
  // A dropped module may have been required by a survivor.
  for (const id of sorted(active)) {
    for (const req of byIdMap.get(id)?.requires ?? []) {
      if (!active.has(req)) errors.push({ id: "E-REQUIREMENT-REMOVED", message: `${id} requires ${req}, which a conflict removed` });
    }
  }
  if (errors.length) return { ...empty(errors, answers), warnings, conflicts };

  const activeModules = sorted(active).map((id) => byIdMap.get(id) as ModuleManifest);

  // 4. Collisions between active modules: checkout order, checkout step id, layout slot.
  const orders = new Map<number, string>();
  const stepIds = new Map<string, string>();
  const slots = new Map<string, string>();
  const checkout: (CheckoutStep & { module: string })[] = [];
  for (const m of activeModules) {
    for (const s of m.contributes.checkoutSteps) {
      const o = orders.get(s.order);
      if (o) errors.push({ id: "E-CHECKOUT-ORDER-COLLISION", message: `checkout order ${s.order} used by ${o} and ${m.id}` });
      const sid = stepIds.get(s.id);
      if (sid) errors.push({ id: "E-CHECKOUT-STEP-COLLISION", message: `checkout step "${s.id}" defined by ${sid} and ${m.id}` });
      orders.set(s.order, m.id);
      stepIds.set(s.id, m.id);
      checkout.push({ ...s, module: m.id });
    }
    for (const slot of Object.keys(m.contributes.layouts)) {
      const other = slots.get(slot);
      if (other) errors.push({ id: "E-LAYOUT-SLOT-COLLISION", message: `layout slot "${slot}" filled by ${other} and ${m.id}` });
      slots.set(slot, m.id);
    }
  }
  checkout.sort((a, b) => a.order - b.order);

  // 5. Follow-up questions declared by active modules.
  const followUps: (Question & { module: string })[] = [];
  const qids = new Map<string, string>();
  try {
    for (const m of activeModules) {
      for (const q of m.questions ?? []) {
        const prev = qids.get(q.id);
        if (prev) {
          errors.push({ id: "E-QUESTION-COLLISION", message: `question "${q.id}" declared by ${prev} and ${m.id}` });
          continue;
        }
        qids.set(q.id, m.id);
        if (q.askWhen && !evaluateCondition(q.askWhen, { answers, active })) continue;
        followUps.push({ ...q, module: m.id });
      }
    }
  } catch (e) {
    errors.push({ id: "E-CONDITION", message: e instanceof Error ? e.message : "askWhen failed" });
  }

  // 6. Stubs are allowed but always announced.
  for (const m of activeModules) {
    if (m.status === "stub") {
      warnings.push({ id: `W-STUB-${m.id.toUpperCase()}`.slice(0, 42), message: `${m.id} is a stub in this version: its routes return 501 until implemented.` });
    }
  }

  // 7. Security profile = union of every active module's controls.
  const controls = new Set<string>();
  for (const m of activeModules) for (const c of m.security.requiredControls) controls.add(c);

  warnings.sort(byId);
  return {
    ok: errors.length === 0,
    answers,
    modules: activeModules.map((m) => ({ id: m.id, version: m.version, status: m.status })),
    conflicts,
    warnings,
    errors,
    followUps,
    checkout,
    securityProfile: { controls: sorted(controls) },
  };
}
