import type { Answers } from "../config/answers.js";
import type { Condition } from "../manifest/types.js";

export const MAX_CONDITION_DEPTH = 3;

export interface ConditionContext {
  readonly answers: Answers;
  readonly active: ReadonlySet<string>;
}

export class ConditionError extends Error {}

const intersects = (want: readonly string[], have: readonly string[]): boolean => want.some((w) => have.includes(w));

/**
 * Evaluates a declarative condition. There is no expression language: only axis membership
 * tests combined with anyOf / allOf / not, so a manifest can never run code.
 */
export function evaluateCondition(cond: Condition, ctx: ConditionContext, depth = 0): boolean {
  if (depth > MAX_CONDITION_DEPTH) throw new ConditionError(`condition nested deeper than ${MAX_CONDITION_DEPTH}`);
  if (cond === "always") return true;
  if (typeof cond !== "object" || cond === null) throw new ConditionError("invalid condition");
  const keys = Object.keys(cond);
  if (keys.length !== 1) throw new ConditionError("a condition object must have exactly one key");
  const { answers, active } = ctx;
  if ("anyOf" in cond) return cond.anyOf.some((c) => evaluateCondition(c, ctx, depth + 1));
  if ("allOf" in cond) return cond.allOf.every((c) => evaluateCondition(c, ctx, depth + 1));
  if ("not" in cond) return !evaluateCondition(cond.not, ctx, depth + 1);
  if ("productTypes" in cond) return intersects(cond.productTypes, answers.productTypes);
  if ("businessModels" in cond) return intersects(cond.businessModels, answers.businessModels);
  if ("customerType" in cond) return cond.customerType.includes(answers.customerType);
  if ("niche" in cond) return cond.niche.includes(answers.niche.preset);
  if ("region" in cond) return cond.region.includes(answers.region);
  if ("module" in cond) return cond.module.some((m) => active.has(m));
  throw new ConditionError(`unknown condition key "${keys[0] ?? ""}"`);
}

export function conditionDepth(cond: Condition): number {
  if (cond === "always" || typeof cond !== "object") return 0;
  if ("anyOf" in cond) return 1 + Math.max(0, ...cond.anyOf.map(conditionDepth));
  if ("allOf" in cond) return 1 + Math.max(0, ...cond.allOf.map(conditionDepth));
  if ("not" in cond) return 1 + conditionDepth(cond.not);
  return 0;
}

/** True if the condition depends on which modules are active (needs fixpoint evaluation). */
export function referencesModules(cond: Condition): boolean {
  if (cond === "always" || typeof cond !== "object") return false;
  if ("module" in cond) return true;
  if ("anyOf" in cond) return cond.anyOf.some(referencesModules);
  if ("allOf" in cond) return cond.allOf.some(referencesModules);
  if ("not" in cond) return referencesModules(cond.not);
  return false;
}
