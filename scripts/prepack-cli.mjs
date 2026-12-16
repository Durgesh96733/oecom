#!/usr/bin/env node
/**
 * Before `pnpm pack`/`pnpm publish` of @oecom/create-store: copies the module catalog and the built-in
 * templates into the package (the CLI looks for them next to dist/). Plain file copies, no symlinks.
 */
import { cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const pkg = fileURLToPath(new URL("../packages/cli/", import.meta.url));
for (const dir of ["modules", "templates"]) {
  await rm(`${pkg}${dir}`, { recursive: true, force: true });
  await cp(`${root}${dir}`, `${pkg}${dir}`, { recursive: true, verbatimSymlinks: true, filter: (src) => !/[\\/](node_modules|\.DS_Store)([\\/]|$)/.test(src) });
}
await cp(`${root}LICENSE`, `${pkg}LICENSE`);
console.log("prepack: copied modules/ and templates/ into packages/cli");
