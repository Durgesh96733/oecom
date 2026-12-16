/**
 * Logic-less renderer (decision D5). It is an interpreter over a flat string map:
 * - syntax: {{ key }} only. No sections, partials, helpers, lambdas, includes or expressions.
 * - unknown keys, unclosed or malformed tags are errors (never silently empty)
 * - escaping is chosen per call from the output context, never by the template
 * - no eval, no Function, no dynamic import, no access to object prototypes (Map lookup only)
 * Only files ending in ".tpl" go through this renderer; module source files are copied verbatim.
 */

export class RenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RenderError";
  }
}

export type EscapeMode = "slug" | "html" | "js-string" | "json";

const KEY_RE = /^[a-z][a-zA-Z0-9]{0,30}(?:\.[a-z][a-zA-Z0-9]{0,30}){0,3}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

function escapeValue(v: string, mode: EscapeMode): string {
  switch (mode) {
    case "slug":
      if (!SLUG_RE.test(v)) throw new RenderError("value is not a slug and cannot be inserted unescaped");
      return v;
    case "html":
      return v.replace(/[&<>"'`=]/g, (c) => `&#${c.charCodeAt(0)};`);
    case "js-string":
      // Safe inside '...', "..." and `...` literals: JSON escaping plus quotes, backtick, ${, and </script.
      return JSON.stringify(v)
        .slice(1, -1)
        .replace(/'/g, "\\u0027")
        .replace(/`/g, "\\u0060")
        .replace(/\$/g, "\\u0024")
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e");
    case "json":
      return JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  }
}

export function render(template: string, vars: ReadonlyMap<string, string>, mode: EscapeMode): string {
  if (template.length > 1_000_000) throw new RenderError("template too large");
  let out = "";
  let i = 0;
  for (;;) {
    const open = template.indexOf("{{", i);
    if (open < 0) {
      if (template.indexOf("}}", i) >= 0) throw new RenderError("stray '}}' in template");
      out += template.slice(i);
      return out;
    }
    const before = template.slice(i, open);
    if (before.includes("}}")) throw new RenderError("stray '}}' in template");
    const close = template.indexOf("}}", open + 2);
    if (close < 0) throw new RenderError("unclosed '{{' in template");
    const key = template.slice(open + 2, close).trim();
    if (!KEY_RE.test(key)) throw new RenderError(`invalid tag "{{${key.slice(0, 40)}}}" (only {{ key }} is supported)`);
    const value = vars.get(key);
    if (value === undefined) throw new RenderError(`unknown variable "${key}"`);
    out += before + escapeValue(value, mode);
    i = close + 2;
  }
}
