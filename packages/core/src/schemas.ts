import { readFileSync } from "node:fs";
import { Ajv2020, type ValidateFunction, type ErrorObject } from "ajv/dist/2020.js";

/**
 * JSON Schemas are first-party and trusted. Ajv compiles them to validator functions at load time;
 * untrusted *data* is only ever passed to those compiled validators, never compiled itself.
 * allErrors is off: on untrusted input we stop at the first error (bounded work).
 */
const ajv = new Ajv2020({ allErrors: false, strict: true, strictRequired: false, allowUnionTypes: true });

const schemaDir = new URL("../schemas/", import.meta.url);
const load = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(name, schemaDir), "utf8")) as Record<string, unknown>;

export const moduleSchemaJson = load("module.schema.json");
export const storeConfigSchemaJson = load("store-config.schema.json");
export const templateSchemaJson = load("template.schema.json");

/** Input variant of store.config.json: `resolved` may be omitted (it is derived). */
const storeConfigInputJson = {
  ...storeConfigSchemaJson,
  $id: "https://oecom.dev/schemas/store-config.input.schema.json",
  required: (storeConfigSchemaJson["required"] as string[]).filter((r) => r !== "resolved"),
};

export const validateModuleJson: ValidateFunction = ajv.compile(moduleSchemaJson);
export const validateStoreConfigJson: ValidateFunction = ajv.compile(storeConfigSchemaJson);
export const validateStoreConfigInputJson: ValidateFunction = ajv.compile(storeConfigInputJson);
export const validateTemplateJson: ValidateFunction = ajv.compile(templateSchemaJson);

export function formatAjvErrors(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((e) => `${e.instancePath || "(root)"} ${e.message ?? "is invalid"}`);
}
