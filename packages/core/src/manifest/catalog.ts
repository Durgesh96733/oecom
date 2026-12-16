import { readdir, readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import { parseUntrustedJson, type SafeJsonLimits } from "../config/safeJson.js";
import { formatAjvErrors, validateModuleJson } from "../schemas.js";
import type { ModuleManifest } from "./types.js";

const MANIFEST_LIMITS: SafeJsonLimits = { maxBytes: 128 * 1024, maxDepth: 12, maxNodes: 20_000, maxStringLength: 1_024 };

export class ManifestError extends Error {
  constructor(public readonly file: string, public readonly problems: string[]) {
    super(`${file}: ${problems.join("; ")}`);
    this.name = "ManifestError";
  }
}

/** Parses and schema-validates one module.json. Even first-party manifests go through the same checks. */
export function parseModuleManifest(text: string, file = "module.json"): ModuleManifest {
  const data = parseUntrustedJson(text, MANIFEST_LIMITS);
  if (!validateModuleJson(data)) throw new ManifestError(file, formatAjvErrors(validateModuleJson.errors));
  return data as unknown as ModuleManifest;
}

/** Loads every modules/<id>/module.json. Symlinked module folders are refused. */
export async function loadCatalog(modulesDir: string): Promise<ModuleManifest[]> {
  const out: ModuleManifest[] = [];
  const entries = (await readdir(modulesDir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const e of entries) {
    if (e.isSymbolicLink()) throw new ManifestError(e.name, ["module folder must not be a symlink"]);
    if (!e.isDirectory()) continue;
    const file = join(modulesDir, e.name, "module.json");
    const st = await lstat(file).catch(() => null);
    if (!st) continue;
    if (!st.isFile()) throw new ManifestError(file, ["module.json must be a regular file"]);
    const m = parseModuleManifest(await readFile(file, "utf8"), file);
    if (m.id !== e.name) throw new ManifestError(file, [`id "${m.id}" must match folder name "${e.name}"`]);
    out.push(m);
  }
  return out;
}
