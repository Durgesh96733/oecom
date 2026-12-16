// Flat config. Security rules here are CI gates (SR-C-02); every disable needs an
// accepted-risks.md entry (scripts/check-suppressions.mjs).
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import security from "eslint-plugin-security";
import noUnsanitized from "eslint-plugin-no-unsanitized";

const banned = [
  { selector: "CallExpression[callee.name='eval']", message: "eval is banned (SR-B-01)." },
  { selector: "NewExpression[callee.name='Function']", message: "new Function is banned (SR-B-01)." },
  { selector: "CallExpression[callee.name='Function']", message: "Function() is banned (SR-B-01)." },
  { selector: "ImportExpression[source.type!='Literal']", message: "Dynamic import of a non-literal is banned (SR-B-01)." },
  { selector: "CallExpression[callee.name='require'][arguments.0.type!='Literal']", message: "Dynamic require is banned (SR-B-01)." },
  { selector: "Property[key.name='shell'][value.value=true]", message: "shell: true is banned; use execFile with argv (SR-B-06)." },
  { selector: "MemberExpression[property.name=/^\\$(queryRaw|executeRaw)(Unsafe)?$/]", message: "Raw SQL is banned; use Prisma query builders (no-raw-sql)." },
  { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: "dangerouslySetInnerHTML requires DOMPurify and a justification + accepted-risks entry (output-encoding)." },
  { selector: "CallExpression[callee.object.name='vm']", message: "node:vm is banned in the generator." },
];

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**", "packages/core/schemas/**", "schemas/examples/node_modules/**", "security/semgrep/*.rules-test.ts"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  security.configs.recommended,
  noUnsanitized.configs.recommended,
  {
    languageOptions: { globals: { process: "readonly", console: "readonly", URL: "readonly", Buffer: "readonly", TextEncoder: "readonly", TextDecoder: "readonly", AbortSignal: "readonly", fetch: "readonly", Response: "readonly", performance: "readonly", structuredClone: "readonly" } },
    rules: {
      "no-restricted-syntax": ["error", ...banned],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-restricted-imports": ["error", { paths: [
        { name: "child_process", message: "Only packages/core/src/exec/run.ts may start processes." },
        { name: "node:child_process", message: "Only packages/core/src/exec/run.ts may start processes." },
        { name: "node:vm", message: "Banned." },
        { name: "vm", message: "Banned." },
      ] }],
      // Path functions are used on validated paths only; the path jail is the control.
      // Kept as warnings so new uses stay visible in review.
      "security/detect-non-literal-fs-filename": "warn",
      "security/detect-object-injection": "off", // high false-positive rate; prototype pollution is handled by safeJson + zod strict + Map lookups
    },
  },
  // Process starts allowed ONLY here: the generator's runner, a dev script, and the generated
  // store's test setup (runs the Prisma CLI with an argv array). See accepted-risks.md.
  { files: ["packages/core/src/exec/run.ts", "scripts/test-semgrep-rules.mjs", "modules/core/files/tests/global-setup.ts"], rules: { "no-restricted-imports": "off" } },
  { files: ["**/test/**", "**/tests/**", "scripts/**", "modules/*/files/scripts/**", "modules/*/files/prisma/**"], rules: { "security/detect-non-literal-fs-filename": "off", "security/detect-non-literal-regexp": "off", "@typescript-eslint/no-non-null-assertion": "off", "@typescript-eslint/no-explicit-any": "off" } },
);
