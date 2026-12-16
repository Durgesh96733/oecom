# Phase 1 Report — Resolution engine, questionnaire, config, generator security, CI pipeline

Status: **complete and approved 2026-12-07** (D10–D13 approved). Date: 2026-12-07.

## 1. What was built

| Area | Where | Notes |
|---|---|---|
| Resolution engine | `packages/core/src/resolve/` | `resolveProfile(answers, catalog)` — pure, deterministic, never throws. Activation to a fixpoint, combination rules as data (`rules.ts`), pairwise conflicts, requirement re-check, checkout-order / step / layout-slot collision detection, follow-up questions, security-profile union |
| Follow-up validation | `resolve/followUps.ts` | Unknown keys rejected; defaults applied; text normalized and allowlisted |
| Answers + sanitization | `config/answers.ts` | zod `.strict()` schemas; NFC + removal of control/format (bidi, zero-width) characters, then allowlist regex |
| Safe JSON parsing | `config/safeJson.ts` | Size, nesting depth (checked *before* parsing), node count, string length; `__proto__` / `constructor` / `prototype` keys rejected |
| store.config.json | `config/storeConfig.ts` | Build (self-validated against the published schema) and load (safe parse → JSON Schema → zod → resolve → follow-ups → **`resolved` must match**: tamper/drift detection) |
| Module manifests | `modules/*/module.json` (18) | All v0.1 modules incl. `perishable-goods` (D9), 5 niche packs, `region-in`. All `status: "stub"` — see §5 |
| Manifest checks | `manifest/catalog.ts`, `manifest/semantic.ts`, `scripts/validate-modules.ts` | JSON Schema + the 8 semantic rules from Phase 0 §3.2, plus: abuse-case controls must be required, no `not: { module }` |
| Questionnaire | `questionnaire/questions.ts`, `packages/cli` | Core axes first, then module follow-ups filtered by `askWhen`. Re-asks on rejected combinations with the explanation |
| CLI | `packages/cli` | `--yes`, `--config`, `--template`, `--trust-template`, `--dry-run`. Strict argument parsing. Writes only `store.config.json` in Phase 1 |
| Path jail + writer | `fs-safe/` | Rejects `..`, absolute, drive letters, NTFS streams, backslashes, Windows reserved names, non-allowlisted characters, case-insensitive collisions. New/empty target only; O_EXCL + O_NOFOLLOW; per-step lstat; realpath re-check |
| Template loading (D4) | `template-source/` | Built-in / local folder / `github:owner/repo#<40-hex SHA>`. Codeload host allowlist, no redirects, timeout, download cap, gunzip cap (zip bomb), **fail-closed in-memory tar reader**, one top folder, file-type allowlist + magic bytes, CSS checks, template.json schema, sha256 integrity, review summary + confirmation |
| Renderer (D5) | `render/render.ts` | `{{ key }}` only; unknown keys and any other syntax are errors; escaping chosen by output context |
| Process runner (D7) | `exec/run.ts` | Allowlisted package managers, argv validation, `shell: false`, `--ignore-scripts` by default, Windows `.cmd` handled without a shell |
| CI pipeline | `.github/workflows/` | See §3 |
| Test matrix | `matrix/profiles/` (12) | Every module appears in at least one profile |
| Repo hygiene | `SECURITY.md`, PR template with security checklist, issue templates, `.githooks/pre-commit`, Dependabot, `docs/security/dependency-reviews.md`, `docs/security/accepted-risks.md` | |

## 2. Tests

**388 tests, all passing** (vitest 5, fast-check 4), plus 22 standalone schema checks and 16 Semgrep rule assertions.

| Suite | What it proves |
|---|---|
| `unit/resolveProfile` (41) | Activation table, DoD variance pair (digital has no shipping step; wholesale has the quote flow, company PO and tenant isolation), all rejections and warnings, conflicts, collisions, catalog-order independence |
| `property/resolve` (fast-check, ~5,000 runs) | Never throws; every successful profile satisfies requires/conflicts, has unique sorted checkout orders, exactly one niche pack, every module's controls, and the core controls |
| `security/config` | 10 parser attacks, 8 config attacks, 15 malicious fixture files, tamper detection, ~3,000 fuzz runs |
| `security/fs-safe` | 31 malicious paths + 5,000-run property test that every accepted path stays inside the root; no-overwrite, symlink target, collisions, limits |
| `security/template` | 9 forbidden file types, 10 CSS attacks, polyglot PNG, 6 template.json attacks, symlink/hardlink in folder, tar: symlink/hardlink/device/FIFO/GNU/pax-linkpath entries, zip-slip, corrupt/truncated/trailing data, ~6,000 tar fuzz runs, GitHub: redirect, oversize, gzip bomb, two top folders, network errors |
| `security/render-exec` | 10 template-syntax attacks, escaping properties (4,000 runs), 11 argv-injection strings, shell never enabled |
| `security/redos` | Every JSON Schema pattern and every regex in `packages/core/src`: star-height check + timing against adversarial strings |
| `unit/semantic` | Each semantic rule fails when it should |
| `cli` | Argument attacks, `--yes`, `--dry-run`, no overwrite, malicious `--config`, round trip, custom template needs `--trust-template`, unpinned template refused |

## 3. Scanner results

| Scanner | Ran here? | Result |
|---|---|---|
| TypeScript strict (`tsc`) | Yes | 0 errors |
| ESLint + security + no-unsanitized + custom bans | Yes | **0 errors, 32 warnings** (see §4). The custom bans were proven to fire on a probe file (7/7) |
| Semgrep — custom rules (`security/semgrep/oecom.yml`) | Yes (1.188.0) | 0 findings on the repo; rule fixture: 13/13 hits, 0 false positives |
| Semgrep — public OWASP / TS / Node packs | **No** — registry blocked in my sandbox | Runs in CI (`security.yml`) |
| gitleaks 8.30.1 | Yes | No leaks |
| pnpm audit | Yes | No known vulnerabilities |
| actionlint 1.7.12 | Yes | Clean; every `uses:` pinned to a 40-hex SHA (checked) |
| OSV-Scanner 2.7.1 | Ran, but **its API was blocked**, so the result is meaningless here | Runs in CI |
| CodeQL, TruffleHog, Trivy, Syft + Grype, dependency review, Scorecard | **No** — need GitHub or network access I don't have | Wired into CI; first real results come on the first push |
| ZAP, Nuclei (DAST) | No — nothing to run against yet | Job is defined but disabled until Phase 2 can start a store (D8) |

## 4. Suppressions and warnings

- **Suppressed findings: none.** `check:suppressions` reports 0 inline disables.
- **32 ESLint warnings, deliberately left visible:**
  - 25 × `security/detect-non-literal-fs-filename` — file APIs on paths that already went through the path jail or are fixed repo paths. Kept as warnings so every new file access is seen in review.
  - 6 × `security/detect-unsafe-regex` — the same patterns the ReDoS test reviewed by hand (bounded optional groups / delimiter-separated repeats) and timed against adversarial input.
  - 1 × `security/detect-bidi-characters` — a test that deliberately contains a bidi override to prove it is rejected.

## 5. Red-team pass (re-reading the generator as an attacker)

| # | Attempt | Result | Fix |
|---|---|---|---|
| RT-1 | `github:acme/tpl` (no SHA) | **Bug**: silently treated as a local folder path | Any `github:` reference must be pinned or it is rejected; test added |
| RT-2 | Archive entry named with ANSI/OSC escape codes | **Bug**: raw escape codes reached your terminal through error messages (output spoofing, fake hyperlinks) | `quoteUntrusted()` escapes untrusted strings in every error; the CLI also runs all printed errors through `terminalSafe()`; failing-first tests added |
| RT-3 | Swap a template file for a symlink between `lstat` and read | **Bug** (race window) | Files opened with `O_NOFOLLOW`; inode/device/size re-checked on the open handle |
| RT-4 | CSS `url(` followed by thousands of spaces | Pattern would have been O(n²) | Replaced with a linear pattern before release; covered by the ReDoS timing test |
| RT-5 | `image-set("https://…")`, `\75rl(…)` escapes, `data:` URLs in CSS | Blocked | Tests added |
| RT-6 | Hand-edit `resolved` to add `marketplace` or drop `csrf-protection` | Blocked (E-RESOLVED-MISMATCH) | — |
| RT-7 | `__proto__` / `constructor.prototype` anywhere in config, template.json, follow-ups | Blocked; `Object.prototype` verified clean | — |
| RT-8 | Gzip bomb, oversize stream, lying `content-length`, redirect to `169.254.169.254` | Blocked | — |
| RT-9 | Windows device names (`CON`, `lpt1.css`), drive letters, ADS (`a:stream`), case collisions | Blocked | — |
| RT-10 | `npm_execpath` pointing at another script | Ignored unless it belongs to the chosen package manager | — |

## 6. Changes against Phase 0 (all small, flagged for you)

1. **Node.js minimum is 22.12, not 20.** Node 20 reached end-of-life in April 2026 and gets no security patches, and the test toolchain (vitest 5) needs 22.12+. Easy to revert if you need Node 20.
2. **Route path pattern:** Phase 0 banned `..` anywhere, which also banned Better Auth's `[...all]` catch-all route (D2). It now bans `..` only as a path segment.
3. **Abuse-case ID pattern** now allows digits after the first letter (`B2B-01`).
4. **Example configs in `schemas/examples/`** are now produced by the real resolver. The Phase 0 versions had hand-written `resolved` sections that the tamper check correctly rejected.
5. **TypeScript 6.0.3**, not 7: typescript-eslint doesn't support TS 7 yet.

## 7. What was NOT built (by design)

- No store app is generated yet (Phase 2). The CLI writes only `store.config.json`.
- All 18 modules are `stub`: manifests exist so the resolver can be tested against the real catalog, but there are no threat-model files or module code. Each is listed in `docs/security/accepted-risks.md`, and becomes `stable` in Phase 3/4 (threat model first).
- No built-in template files yet (Phase 4). `atelier`, `forge` and `market` are reserved names.
- The DAST job is defined but disabled; generated-store scanning covers only the config output until Phase 2.
- Pairwise-coverage computation for the matrix (Phase 5).
- npm publishing, provenance, Sigstore signing and SBOM attached to releases (Phase 5).

## 8. Assumptions

- The repository will live on GitHub; the CI security pipeline depends on it (CodeQL, dependency review, Scorecard, private vulnerability reporting).
- `@oecom/core` will be published alongside the CLI (currently `private`); revisit in Phase 5 whether to bundle instead.
- A `store.config.json` that references a local template path stores an absolute path, which includes your username. That is fine locally; Phase 5 will make it relative before configs are shared.

## 9. Risks carried forward

| Risk | Plan |
|---|---|
| Real CI results unknown until first push (CodeQL, Trivy, Grype, TruffleHog, Scorecard, public Semgrep packs) | Push to GitHub and review the first run before Phase 2 starts, or at the start of Phase 2 |
| Local attacker racing the generator inside the target folder | Accepted (`risk:local-race`); O_EXCL/O_NOFOLLOW limit it |
| Ajv compiles our schemas with `new Function` | Accepted (`risk:ajv-codegen`); only first-party schemas; reconsider precompiled validators in Phase 5 |
| harden-runner in audit mode only, Linux only | Move to `block` with an egress allowlist once a baseline exists (Phase 5) |
