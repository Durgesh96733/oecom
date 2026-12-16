# Security Requirements (Phase 0)

Every requirement has an ID, a verification method, and the phase it lands in. "Test" means
an automated test that fails the build. Requirements are not met by documentation alone.

## 1. Generator (Part B)

| ID | Requirement | Verified by | Phase |
|---|---|---|---|
| SR-B-01 | Templates are data: no hooks, scripts, eval, `Function`, dynamic import of template content | Lint + Semgrep ban; malicious-template fixtures | 1 |
| SR-B-02 | Custom templates limited to tokens, layout variants, CSS, PNG/JPEG/WebP/AVIF, WOFF2 (D4) | File-type + magic-byte allowlist tests | 1 |
| SR-B-03 | GitHub templates: host allowlist, HTTPS, commit-SHA pin, ≤ 5 MB, ≤ 300 files, sha256 integrity | Template-source tests with mocked network | 1 |
| SR-B-04 | Reject symlinks, hardlinks, absolute paths, `..`, zip-slip, Windows reserved names/ADS; write only inside target dir | Path-jail property tests (fast-check) + fixtures | 1 |
| SR-B-05 | Show file summary and require confirmation before writing a custom template | CLI test (non-TTY without `--yes-template` fails closed) | 1 |
| SR-B-06 | No shell strings: `execFile` + argv; allowlisted binaries; strict name regex | Semgrep rule; injection payload tests | 1 |
| SR-B-07 | Install with `--ignore-scripts`; explain and ask before enabling | Install test | 1 |
| SR-B-08 | `--config`: ≤ 64 KiB, depth ≤ 8, prototype-pollution safe, schema-validated, ReDoS-safe regexes | Fuzz + fixtures + regex audit | 1 |
| SR-B-09 | `resolved` block re-derived and compared on regenerate | Tamper test | 1 |
| SR-B-10 | No telemetry | Network-call test | 1 |
| SR-B-11 | Provenance publish, 2FA, Sigstore-signed release, CycloneDX SBOM per release | Release workflow | 5 |
| SR-B-12 | Scoped name, reserved look-alikes, exact-pinned generated deps | Lockfile check in matrix | 1/5 |

## 2. CI gates (Part C) — all fail on HIGH/CRITICAL

| ID | Gate | Runs on | Phase |
|---|---|---|---|
| SR-C-01 | Semgrep (OWASP, TS, Next.js + custom rules), CodeQL security-extended | repo + every matrix store | 1 |
| SR-C-02 | ESLint security + no-unsanitized + custom rules, `tsc --strict` | repo + every matrix store | 1 |
| SR-C-03 | gitleaks + TruffleHog (CI and pre-commit), including generated output | repo + every matrix store | 1 |
| SR-C-04 | pnpm audit, OSV-Scanner, Trivy (vulns + licenses), Syft SBOM + Grype | repo + every matrix store | 1 |
| SR-C-05 | Dependency review on PRs, Renovate, Scorecard, SHA-pinned actions, harden-runner, least-privilege token | repo | 1 |
| SR-C-06 | Trivy config + hadolint on generated Dockerfile | every matrix store | 2 |
| SR-C-07 | ZAP baseline + Nuclei per PR; ZAP active nightly + release (D8) | every matrix store | 5 (skeleton in 1) |
| SR-C-08 | Security-header check (Observatory-style) | every matrix store | 2 |
| SR-C-09 | Suppression without accepted-risks.md entry fails the build | repo | 1 |
| SR-C-10 | Module manifest schema + semantic validation | repo | 1 |

## 3. Control catalogue (generated stores, Part A)

These IDs are the closed enum in `module.schema.json`. `core` always includes the ones
marked **C**; modules add the rest. The resolver unions them into the store's security profile.

| Control ID | Requirement | ASVS 4.0.3 area | Core |
|---|---|---|---|
| server-side-pricing | Prices, tax, discount, shipping, totals computed server-side from DB; client values ignored | V11 business logic | C |
| integer-money | Integer minor units; branded `Money` type; no floats | V11 | C |
| quantity-bounds | Reject ≤0, fractional, > max, overflow quantities/amounts | V5, V11 | C |
| order-state-machine | Explicit transitions; illegal ones rejected and logged | V11 | C |
| webhook-signature-verify | Provider signature checked on raw body | V13 | C |
| webhook-replay-window | Timestamp tolerance ≤ 5 min | V13 | C |
| webhook-amount-match | Amount, currency, order id match stored order | V11 | C |
| webhook-idempotency | Event id unique constraint; processing idempotent | V11 | C |
| inventory-row-lock | Stock decrement in a transaction with row lock / conditional update | V11 | — |
| coupon-atomic-redeem | Redemption count enforced atomically (unique constraint + conditional update) | V11 | — |
| idempotency-key-checkout | Payment creation idempotent per cart | V11 | C |
| pci-saq-a-hosted-payment | Only hosted checkout / provider iframes; no card fields in store DOM | V9 | C |
| session-cookie-hardening | HttpOnly, Secure, SameSite=Lax/Strict, `__Host-` prefix, short lifetime | V3 | C |
| session-rotation | New session on login and privilege change; revoke on password change | V3 | C |
| argon2id-passwords | Argon2id (OWASP params) | V2 | C |
| breached-password-check | k-anonymity HIBP range check, min length 12, no hints | V2 | C |
| no-account-enumeration | Identical responses/timing for unknown accounts | V2 | C |
| rate-limit-auth | Login, signup, reset, OTP: limit + backoff/lockout | V2 | C |
| rate-limit-sensitive | Checkout, coupon, license validation, quote submit | V11 | C |
| single-use-hashed-tokens | CSPRNG, SHA-256 at rest, single use, ≤ 30 min expiry | V2 | C |
| admin-mfa-required | TOTP/WebAuthn mandatory for admin role | V2 | C |
| central-policy-deny-default | One `can(actor, action, resource)` layer; routes without policy fail lint | V4 | C |
| object-level-authz | Ownership check on every resource read/write | V4 | C |
| tenant-isolation-vendor | Every vendor query scoped by vendorId via policy | V4 | — |
| tenant-isolation-company | Every B2B query scoped by companyId via policy | V4 | — |
| admin-route-isolation | `(admin)` route group, separate layout guard, stricter limits | V4 | C |
| audit-log | Append-only log of logins, role changes, refunds, admin actions | V7 | C |
| zod-boundary-validation | body/query/params/headers/webhooks validated; `.strict()` rejects unknown fields | V5 | C |
| no-raw-sql | `$queryRaw`/`$executeRaw` banned by lint | V5 | C |
| output-encoding | React encoding; `dangerouslySetInnerHTML` only with DOMPurify + justification comment | V5 | C |
| csp-nonce | Nonce-based CSP, no `unsafe-inline` scripts | V14 | C |
| security-headers | HSTS, nosniff, Referrer-Policy, Permissions-Policy, frame-ancestors | V14 | C |
| csrf-protection | Origin check + token on state-changing routes | V4/V13 | C |
| cors-allowlist | Explicit origin allowlist; no `*` with credentials | V14 | C |
| safe-redirects | Relative-path allowlist only | V5 | C |
| ssrf-guard | Host allowlist, block private/link-local/metadata IPs after DNS resolution, timeouts, no redirects to blocked | V12 | — |
| upload-hardening | Size limit, MIME + magic bytes, random names, outside web root, never executed | V12 | — |
| signed-expiring-downloads | HMAC-signed, user-bound, ≤ 15 min URLs | V4/V12 | — |
| download-limits | Per-grant count enforced atomically | V11 | — |
| csprng-license-keys | `crypto.randomBytes`; hashed if only validation needed; rate-limited validation | V6 | — |
| env-validation-at-boot | zod env schema; refuse start on missing/weak secrets | V14 | C |
| no-secrets-in-client-bundle | Build test greps `.next/static` for every secret value and server-only marker | V14 | C |
| pii-minimization | Collect only fields a module declares | V8 | C |
| field-encryption-at-rest | AES-256-GCM for designated fields (e.g. GSTIN, phone) | V6/V8 | — |
| pii-log-redaction | Logger redacts emails, tokens, addresses, card-adjacent fields | V7 | C |
| data-export-delete | Account export (JSON) and deletion/anonymization endpoints | V8 | C |
| generic-prod-errors | No stack traces, SQL or paths in production responses | V7 | C |
| pinned-dependencies | Exact versions + lockfile in generated app | V14 | C |
| nonroot-container | Generated Dockerfile: non-root, minimal base, no secrets | V14 | C |

## 4. Adversarial test suites (run on every matrix profile)

Price/quantity/currency tampering · forged/replayed/out-of-order/mismatched webhooks ·
IDOR on orders, addresses, invoices, downloads, subscriptions, quotes · tenant isolation ·
customer→vendor→admin escalation (mass assignment) · concurrent last-item checkout, double
coupon, double webhook · CSRF · open redirect · SSRF (incl. DNS rebinding to 169.254.169.254) ·
path traversal · XSS corpus · rate-limit and lockout · secret-in-bundle · fast-check fuzzing of
resolveProfile, config parser, template loader, money/tax math.
