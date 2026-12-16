import { FORBIDDEN_KEYS, LABEL_RE, SLUG_VALUE_RE, normalizeText, type FollowUpValue } from "../config/answers.js";
import type { Question } from "../manifest/types.js";
import type { Diagnostic } from "./resolveProfile.js";

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;

/**
 * Validates answers to follow-up questions against the questions the resolver emitted.
 * Unknown keys are errors (a config cannot smuggle settings for inactive modules).
 * Missing answers take the question's default. Returns a null-prototype-free plain object
 * built key by key, so no input object is ever reused.
 */
export function validateFollowUps(
  questions: readonly Question[],
  raw: Readonly<Record<string, FollowUpValue>>,
): { values: Record<string, FollowUpValue>; errors: Diagnostic[] } {
  const errors: Diagnostic[] = [];
  const values: Record<string, FollowUpValue> = {};
  const known = new Set(questions.map((q) => q.id));
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key) || !known.has(key)) {
      errors.push({ id: "E-UNKNOWN-FOLLOWUP", message: `"${key}" is not a question for this store profile` });
    }
  }
  for (const q of questions) {
    const has = Object.prototype.hasOwnProperty.call(raw, q.id);
    const v: unknown = has ? raw[q.id] : q.default;
    const bad = (why: string) => errors.push({ id: "E-INVALID-FOLLOWUP", message: `${q.id}: ${why}` });
    switch (q.type) {
      case "confirm":
        if (typeof v !== "boolean") bad("expected true or false");
        else values[q.id] = v;
        break;
      case "integer": {
        const min = q.integer?.min ?? 0;
        const max = q.integer?.max ?? 0;
        if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min || v > max) bad(`expected a whole number from ${min} to ${max}`);
        else values[q.id] = v;
        break;
      }
      case "select": {
        const opts = (q.options ?? []).map((o) => o.value);
        if (typeof v !== "string" || !opts.includes(v)) bad(`expected one of ${opts.join(", ")}`);
        else values[q.id] = v;
        break;
      }
      case "multiselect": {
        const opts = (q.options ?? []).map((o) => o.value);
        if (!Array.isArray(v) || v.length === 0 || v.length > opts.length || new Set(v).size !== v.length || !v.every((x) => typeof x === "string" && opts.includes(x))) {
          bad(`expected one or more of ${opts.join(", ")}`);
        } else values[q.id] = [...(v as string[])].sort();
        break;
      }
      case "text": {
        const maxLen = q.text?.maxLength ?? 60;
        if (typeof v !== "string") {
          bad("expected text");
          break;
        }
        const t = normalizeText(v.slice(0, maxLen * 4));
        const charset = q.text?.charset ?? "label";
        const re = charset === "slug" ? SLUG_VALUE_RE : charset === "email" ? EMAIL_RE : LABEL_RE;
        if (t.length > maxLen || !re.test(t)) bad(`text is too long or contains characters that are not allowed`);
        else values[q.id] = t;
        break;
      }
    }
  }
  return { values, errors };
}
