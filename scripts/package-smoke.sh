#!/usr/bin/env bash
# Packs @oecom/core and @oecom/create-store exactly as they would be published, installs the
# tarballs into an empty project (install scripts off) and generates a store through the bin
# symlink, the way `npm create @oecom/store` runs it. Catches packaging mistakes (missing files,
# workspace links, entry-point detection through symlinks — RT-35).
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
node "$root/scripts/prepack-cli.mjs"
(cd "$root/packages/core" && pnpm pack --pack-destination "$work/pk" >/dev/null)
(cd "$root/packages/cli" && pnpm pack --pack-destination "$work/pk" >/dev/null)
mkdir -p "$work/app/out"
cd "$work/app"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund "$work"/pk/*.tgz >/dev/null
cd out
../node_modules/.bin/create-store --config "$root/matrix/profiles/01-physical-fashion-b2c.store.config.json" --skip-install >/dev/null
test -f matrix-01/package.json && test -f matrix-01/src/generated/modules.ts && test -f matrix-01/docs/CUSTOMERS.md
echo "package smoke test passed ($(ls "$work"/pk))"
