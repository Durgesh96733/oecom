# Dependency reviews ("what could go wrong")

Every dependency is attack surface. Each one gets a short review before it is added. Versions are
exact-pinned (`.npmrc save-exact`), the lockfile is committed, and install scripts never run
(`ignore-scripts=true`; pnpm's `onlyBuiltDependencies` list is empty).

## Runtime dependencies of the published CLI

| Package | Version | Why | What could go wrong | Mitigation |
|---|---|---|---|---|
| `zod` | 4.6.7 | Validates and normalizes every answer and config value | A parser bug accepts bad input; ReDoS in a built-in validator | Zero dependencies. We use only our own audited regexes (ReDoS test). JSON Schema validation (Ajv) runs as a second, independent check |
| `ajv` | 8.20.0 | Validates manifests, configs and templates against the published JSON Schemas | Ajv compiles schemas to JS with `new Function`. If an attacker controlled a *schema*, that would be code execution | Only our own first-party schemas are compiled. Untrusted data is only *validated*. `allErrors: false` bounds the work on hostile input. Registered as `risk:ajv-codegen`; precompiled standalone validators reconsidered in Phase 5. Four small transitive deps (fast-deep-equal, fast-uri, json-schema-traverse, require-from-string) |
| `@clack/prompts` | 1.9.0 | Interactive questions | Terminal escape injection via displayed text; compromised release | Only our own prompt strings and validated values are displayed. Template summaries show validated paths only (allowlisted characters). Small dependency tree (sisteransi, @clack/core, fast-wrap-ansi, fast-string-width) |

## Not added, on purpose

| Candidate | Decision | Reason |
|---|---|---|
| `node-tar` / `tar-stream` | Not used. We wrote a ~150-line fail-closed ustar reader | We never extract archives to disk. We only need file names and bytes, and we refuse every entry type except plain files, directories and pax path headers. node-tar's extraction code (several past path-traversal CVEs) is never needed. The reader is fuzzed with random and bit-flipped archives (6,000 runs per CI run) |
| Handlebars / EJS / Eta | Not used (decision D5) | They compile templates with `new Function`. Our renderer is a small interpreter with `{{ key }}` substitution only |
| `execa`, `cross-spawn` | Not used | `cross-spawn` runs `.cmd` shims on Windows through `cmd.exe`, i.e. a shell. We run the package manager's JS entry with `node` instead, or print the command |
| `secure-json-parse` | Not used | Our parser rejects the dangerous keys, nesting depth, node count and string length in about 60 lines, with property tests |

## Generated store dependencies (Phase 2)

Exact versions, `ignore-scripts=true`, empty `onlyBuiltDependencies`. Verified by installing with
scripts disabled: only Prisma's own packages ship install scripts (a Node version check and an
engine download), and `prisma generate` fetches the engine on demand (decision D7).

| Package | Version | Why | What could go wrong | Mitigation |
|---|---|---|---|---|
| next / react / react-dom | 16.5.0 / 19.3.1 | App framework (spec) | Framework vulnerabilities; middleware bypasses have happened before (CVE-2025-29927) | Authorization is never done in `proxy.ts` (middleware): every route and page checks policy itself. Pinned; Dependabot + audit gate |
| @prisma/client, prisma, adapters (libsql, pg) | 7.10.1 | ORM (spec) | Engine binary from binaries.prisma.sh; transitive `effect` ReDoS | Engine checksum-verified by Prisma; `effect` overridden to a fixed version (`risk:effect-override`); raw SQL banned |
| @libsql/client | 0.18.0 | SQLite driver for development | Native binary | Prebuilt platform packages, no install scripts |
| better-auth | 1.7.29 | Authentication (D2) | Auth bugs; depends on `@better-auth/telemetry` | Telemetry explicitly disabled; our own rate limits, enumeration-safe sign-up and policy layer on top; tests cover enumeration, brute force, role injection |
| @node-rs/argon2 | 2.2.2 | Argon2id password hashing | Native code | Prebuilt platform packages, no install scripts; OWASP parameters asserted by a test |
| stripe | 23.2.0 | Hosted Checkout + webhook verification | SDK bugs; SDK telemetry | `telemetry: false`; signatures verified with the SDK's `constructEvent` and a 300 s tolerance |
| zod | 4.6.7 | Boundary validation | — | Same as generator |
| server-only | 0.0.1 | Build-time guard against importing server code in the browser | — | Plus a post-build bundle scan |
| tailwindcss, @tailwindcss/postcss | 4.3.5 | Styling (build time only) | Native oxide/lightningcss binaries | Prebuilt platform packages, no install scripts |
| vitest, tsx, typescript, @types/* | dev only | Tests and scripts | — | Not shipped in the production image's runtime path |

Not added: `isomorphic-dompurify` (pulls in jsdom). No raw HTML is rendered yet; it arrives with the
first module that needs rich text, together with its review.

## Development-only dependencies

| Package | Version | Notes |
|---|---|---|
| typescript | 6.0.3 | 7.x not yet supported by typescript-eslint (peer range `<6.1`) |
| vitest | 5.1.2 | Requires Node ≥ 22.12 for development |
| fast-check | 4.11.0 | Property-based tests; one dependency (pure-rand) |
| eslint 10.16.0, typescript-eslint 8.74.0, eslint-plugin-security 4.2.1, eslint-plugin-no-unsanitized 4.1.5, @eslint/js 10.0.1 | — | SAST gates |
| safe-regex2 | 5.1.2 | Star-height heuristic for the ReDoS audit |
| tsx | 4.23.15 | Runs the TypeScript CI scripts |

## GitHub Actions

All actions are pinned to full commit SHAs, with the release version in a comment. Dependabot
updates the pin and the comment together.

**Why this matters, concretely:** on 19 March 2026 attackers force-pushed 76 of 77 version tags of
`aquasecurity/trivy-action` (and all tags of `setup-trivy`) to commits carrying a credential
stealer (CVE-2026-33634, GHSA-69fq-xp46-6x23). Workflows that referenced a tag ran the malware.
Workflows pinned to a safe commit SHA did not. Our Trivy step is pinned to the post-incident
release `v0.36.0` commit `ed142fd0…`, and the Trivy binary version is pinned too (`v0.77.0`), never
`latest`.

The gitleaks binary is downloaded at a pinned version and checked against the release's SHA-256
checksum file before it runs.

| Action | Pinned version | Purpose |
|---|---|---|
| actions/checkout | v7.0.1 | `persist-credentials: false` everywhere |
| actions/setup-node | v7.2.0 | |
| pnpm/action-setup | v6.1.1 | |
| step-security/harden-runner | v2.24.0 | Egress audit on Linux jobs; move to `block` with an allowlist after a baseline in Phase 5 |
| github/codeql-action | v4.39.5 | CodeQL + SARIF upload |
| trufflesecurity/trufflehog | v3.100.1 | |
| google/osv-scanner-action | v2.7.1 | Reusable workflow |
| aquasecurity/trivy-action | v0.36.0 | See incident above |
| anchore/sbom-action | v0.24.4 | Syft, CycloneDX |
| anchore/scan-action | v7.4.3 | Grype |
| actions/dependency-review-action | v5.0.1 | License allowlist + severity gate |
| ossf/scorecard-action | v2.6.0 | |
| actions/upload-artifact | v7.0.2 | |
| zaproxy/action-baseline | v0.15.0 | DAST, enabled from Phase 2/5 |
| projectdiscovery/nuclei-action | v3.1.1 | DAST, enabled from Phase 2/5 |
