# create-oecom-store

Generate an ecommerce store whose **features, data model, checkout and page layouts** follow your
business: what you sell, how you sell it, who buys it, and your niche. Security is built in from the start.

> **Status: v0.1.0, pre-release.** All five build phases are complete. The generator builds a complete
> Next.js store (catalog, cart, checkout engine, hosted payments, accounts, admin) from `core` plus
> 15 stable modules: physical, digital, perishable, services, subscriptions, dropshipping,
> consumer and business experiences, wholesale with net terms, the India region pack and five
> niche packs. It also has three templates. `marketplace` and `print-on-demand` are planned (stubs).
> The security work is extensive but **not an independent audit**: read
> `docs/phase-5/SECURITY-REPORT.md` and have the store reviewed before real customers use it.

Guides: [User guide](docs/USER-GUIDE.md) · [Modules](docs/MODULES.md) · [Security report](docs/phase-5/SECURITY-REPORT.md) · [Changelog](CHANGELOG.md)

## Quick start (development)

```bash
pnpm install          # dependency install scripts are disabled by .npmrc
pnpm build
node packages/cli/dist/index.js my-store            # interactive
node packages/cli/dist/index.js my-store --yes      # defaults
node packages/cli/dist/index.js --config matrix/profiles/02-digital-courses-b2c.store.config.json --dry-run
```

This writes a complete store into `my-store/` (plus `store.config.json`, the file it can be
regenerated from), installs dependencies with install scripts disabled, and creates a local
SQLite database with sample products. Then: `cd my-store && pnpm dev`.

## How answers change the store

| Your answers | Modules | Checkout |
|---|---|---|
| physical · one-time · consumers · fashion | core, physical-goods, b2c-experience, niche-fashion | cart → account **or guest** → address → shipping → review → payment |
| digital · one-time · consumers · courses | core, digital-goods, b2c-experience, niche-courses | cart → account → review → payment (**no shipping, no guests**) |
| services · one-time · consumers | core, services-booking, b2c-experience | cart → account → **choose a time** → review → payment |
| perishable · subscription · consumers · India | core, physical-goods, perishable-goods, subscriptions, b2c-experience, region-in | cart → account → address → **delivery window** → shipping → review → payment (Razorpay or cash on delivery) |
| physical · wholesale · businesses · electronics · India | core, physical-goods, b2b-wholesale, b2b-experience, niche-electronics, region-in | cart → account → company PO → GST details → address → shipping → review → **request quote**, pay, or **pay by invoice** |

See `docs/phase-0/README.md` for every rule and `matrix/profiles/` for the 12 profiles CI tests.

## Security

Scope, stated honestly: these checks find many problems. They do not prove there are none.

- Generator: templates are data only (no code); pinned GitHub templates with hash checks; path jail
  and no-overwrite writes; a fail-closed archive reader; no shell; dependency install scripts off by default; no telemetry.
- CI gates (`.github/workflows/`): Semgrep (OWASP + custom rules), CodeQL, ESLint security rules,
  gitleaks, TruffleHog, pnpm audit, OSV-Scanner, Trivy, Syft SBOM + Grype, dependency review,
  OpenSSF Scorecard. All actions are pinned to commit SHAs. Every matrix store is generated, type-checked,
  tested on SQLite **and PostgreSQL**, built, and scanned. DAST (ZAP baseline, Nuclei and an
  app-specific probe, `scripts/dast-probe.mjs`) runs against three live stores, with a full ZAP scan
  nightly.
- Docs: `docs/security/` holds the threat model, requirements, accepted risks and dependency reviews.
- Report vulnerabilities privately: see [SECURITY.md](SECURITY.md).

## License

MIT
