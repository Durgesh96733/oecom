import { z } from "zod";

export const PRODUCT_TYPES = ["physical", "digital", "services", "perishable"] as const;
export const BUSINESS_MODELS = ["one-time", "subscription", "b2b-wholesale", "dropshipping", "marketplace", "print-on-demand"] as const;
export const CUSTOMER_TYPES = ["b2c", "b2b", "both"] as const;
export const NICHE_PRESETS = ["generic", "fashion", "electronics", "courses", "pet-care", "beauty", "grocery", "art"] as const;
export const REGIONS = ["none", "in"] as const;

export type ProductType = (typeof PRODUCT_TYPES)[number];
export type BusinessModel = (typeof BUSINESS_MODELS)[number];
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export type NichePreset = (typeof NICHE_PRESETS)[number];
export type Region = (typeof REGIONS)[number];

export const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Normalizes user free text before it is validated. It never makes text "safe" on its own:
 * the result is still checked against a strict allowlist regex by the caller.
 * - NFC normalization (so visually equal strings compare equal)
 * - removes control and format characters (incl. bidi overrides U+202A–U+202E, U+2066–U+2069, zero-width)
 * - collapses whitespace runs, trims
 */
export function normalizeText(input: string): string {
  return input
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/** Display-only label. Letters, digits, space and a few punctuation marks; nothing that is markup, path or shell syntax. */
export const LABEL_RE = /^[\p{L}\p{N} &'.,-]*$/u;
export const PROJECT_NAME_RE = /^[a-z][a-z0-9-]{0,49}$/;
export const FOLLOWUP_KEY_RE = /^[a-z][a-zA-Z0-9]{1,40}$/;
export const SLUG_VALUE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

const label = (max: number) =>
  z
    .string()
    .max(max * 4) // raw cap before normalization (bounded work)
    .transform(normalizeText)
    .pipe(z.string().max(max).regex(LABEL_RE, "only letters, numbers, spaces and & ' . , - are allowed"));

export const followUpValueSchema = z.union([
  z.string().max(200),
  z.boolean(),
  z.number().int().min(-1_000_000).max(1_000_000_000),
  z.array(z.string().regex(SLUG_VALUE_RE)).max(20),
]);
export type FollowUpValue = z.infer<typeof followUpValueSchema>;

const nonEmptyUnique = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z
    .array(item)
    .min(1)
    .max(max)
    .refine((a) => new Set(a).size === a.length, "values must be unique");

export const answersSchema = z
  .object({
    productTypes: nonEmptyUnique(z.enum(PRODUCT_TYPES), 4),
    businessModels: nonEmptyUnique(z.enum(BUSINESS_MODELS), 3),
    customerType: z.enum(CUSTOMER_TYPES),
    niche: z.object({ preset: z.enum(NICHE_PRESETS), label: label(60).optional() }).strict(),
    region: z.enum(REGIONS),
    followUps: z
      .record(
        z.string().regex(FOLLOWUP_KEY_RE).refine((k) => !FORBIDDEN_KEYS.has(k), "reserved key"),
        followUpValueSchema,
      )
      .refine((r) => Object.keys(r).length <= 60, "too many follow-up answers")
      .default({}),
  })
  .strict();

export type Answers = z.output<typeof answersSchema>;

export const projectSchema = z
  .object({
    name: z.string().regex(PROJECT_NAME_RE, "use lowercase letters, digits and dashes, starting with a letter (max 50)"),
    displayName: label(60).pipe(z.string().min(1)),
    packageManager: z.enum(["pnpm", "npm"]),
    currency: z.string().regex(/^[A-Z]{3}$/).default("USD"),
    locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).default("en-US"),
  })
  .strict();
export type Project = z.output<typeof projectSchema>;

export const DEFAULT_ANSWERS: Answers = {
  productTypes: ["physical"],
  businessModels: ["one-time"],
  customerType: "b2c",
  niche: { preset: "generic" },
  region: "none",
  followUps: {},
};
