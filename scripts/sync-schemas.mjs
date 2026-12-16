// Copies the canonical JSON Schemas (/schemas) into packages/core/schemas so the core
// package can ship them. The copy is gitignored; /schemas is the only source of truth.
import { mkdirSync, copyFileSync, readdirSync } from "node:fs";
const src = new URL("../schemas/", import.meta.url);
const dst = new URL("../packages/core/schemas/", import.meta.url);
mkdirSync(dst, { recursive: true });
for (const f of readdirSync(src)) if (f.endsWith(".schema.json")) copyFileSync(new URL(f, src), new URL(f, dst));
