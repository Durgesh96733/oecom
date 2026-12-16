# System Threat Model (Phase 0)

Method: STRIDE per element, on two systems — **(B) the generator** and **(A) every generated
store**. Per-module threat models (docs/threats/<module>.md) extend this one and are written
before each module's code. This document states what we defend against, not a guarantee.

## 1. Actors

| Actor | Trust | Notes |
|---|---|---|
| Developer running the CLI | Trusted for intent, **not** for input | Their config/template may come from somewhere hostile |
| Template author (third party) | **Untrusted** | Could be malicious or compromised |
| Config file author | **Untrusted** | A shared `store.config.json` is an attack vector |
| Maintainers / CI | Trusted, high value | Account takeover = supply-chain compromise |
| npm registry, GitHub | Semi-trusted infrastructure | Typosquats, dependency confusion |
| Anonymous shopper | Untrusted | |
| Customer | Authenticated, untrusted for other users' data | |
| B2B buyer / company admin | Authenticated, scoped to one company | |
| Vendor (marketplace) | Authenticated, scoped to own catalog/orders | |
| Store admin | Highly privileged | MFA required |
| Payment provider (Stripe / Razorpay) | Trusted only via verified signature | |
| Supplier / POD / shipping APIs | Untrusted responses | SSRF and data-poisoning source |

## 2. Assets

Generator: maintainer npm/GitHub credentials, release pipeline, the published package,
developer's machine and filesystem. Store: payment integrity (prices, totals, refunds),
customer PII, sessions and credentials, digital goods and license keys, inventory,
B2B pricing and invoices, admin capability, secrets (provider keys, webhook secrets), audit log.

## 3. Trust boundaries

```
 (B) GENERATOR
 [developer shell] --argv/answers--> [CLI] --config/template bytes--> [core: parse+validate]
       [GitHub @SHA] --tarball--> [template-source] --files--> [fs-safe write plan] --> target dir only
       [CLI] --execFile(argv[])--> [pnpm --ignore-scripts] --> [npm registry]

 (A) GENERATED STORE
 [browser] --HTTPS--> [Next.js server: zod -> policy -> service -> Prisma] --> [DB]
 [Stripe/Razorpay] --signed webhook--> [webhook route]
 [store server] --allowlisted fetch--> [supplier / POD / shipping APIs]
 [admin browser] --HTTPS + MFA--> [(admin) route group]
```

## 4. STRIDE — (B) Generator

| ID | STRIDE | Threat | Mitigation | Test |
|---|---|---|---|---|
| GEN-01 | T/E | Template writes outside target dir (`../`, absolute path, zip-slip, symlink, hardlink, Windows reserved names / ADS) | Path jail: normalize, resolve, compare against realpath of target; reject links; file-type allowlist; write plan computed before any write | malicious-template fixtures |
| GEN-02 | E | Template runs code in the generator (hooks, `eval`, `Function`, dynamic `import`) | Templates are data; logic-less interpreter; lint + Semgrep ban on eval/Function/dynamic import in `packages/` | renderer property tests, lint gate |
| GEN-03 | E | Template ships code that runs in the generated store | D4: custom templates have no JS/TSX/SVG | fixture with .tsx/.svg rejected |
| GEN-04 | E | Command injection via project name or answers | `execFile` + argv arrays only; strict regex on names; Semgrep rule bans `exec`/`shell:true` | injection payload tests |
| GEN-05 | E | Malicious install scripts in generated deps | `--ignore-scripts`; explicit prompt to enable; pinned versions + lockfile | install test asserts flag |
| GEN-06 | T | Prototype pollution / ReDoS / memory blow-up via `--config` | size & depth caps, safe JSON parse, `propertyNames` ban, schema; regex audited with a ReDoS checker | fast-check fuzz + fixtures |
| GEN-07 | T | GitHub template swapped after review (moving branch) | Commit SHA pin + sha256 of normalized file set stored in config | regenerate-with-changed-hash test |
| GEN-08 | S | SSRF / unexpected hosts when fetching templates | Host allowlist (`codeload.github.com`, `api.github.com`), HTTPS only, redirect check, timeout, size cap | fetch tests with mocked hosts |
| GEN-09 | S/T | Typosquat or compromised published package | Scoped name, reserved look-alikes, npm trusted publishing with provenance, 2FA, Sigstore-signed releases, SBOM | release workflow checks |
| GEN-10 | T | Compromised CI action | Actions pinned by SHA, least-privilege `GITHUB_TOKEN`, harden-runner, Scorecard | Scorecard gate |
| GEN-11 | I | Telemetry leaks project info | No telemetry | test: no network calls except template fetch + package manager |
| GEN-12 | R | Hand-edited `store.config.json` adds/removes modules silently | `resolved` re-derived and compared | tamper test |
| GEN-13 | T/E | (Phase 4) A template, once **applied**, affects the live store: CSS loads remote resources, escapes the template folder, or breaks the store build | Template CSS is bundled from `src/styles/template/` only after D4 validation; `url()` must resolve (relative to the stylesheet) to a file inside the template; no imports/remote/data URLs; tokens restricted to a safe character set; store CSP `img-src`/`font-src 'self'` as a second layer | `template` security tests, compose template test |
| GEN-14 | S | (Phase 4) Template CSS restyles the store to mislead its own shoppers (e.g. hides a price detail) | Accepted: the store owner chose and reviewed the template (custom templates need explicit confirmation or `--trust-template`); CSS cannot run code or change server-side behaviour | `risk:template-visual` |
| GEN-15 | T | (Phase 4) Regenerating from `store.config.json` silently uses a changed custom template | Path and GitHub templates must match the recorded integrity hash; built-ins come from the installed generator version | CLI config-mode load |

## 5. STRIDE — (A) Generated store

| ID | STRIDE | Threat | Primary controls |
|---|---|---|---|
| STO-01 | T | Price / total / currency tampering from the client | server-side-pricing, integer-money, quantity-bounds |
| STO-02 | S/T | Forged, replayed, out-of-order, or amount-mismatched payment webhooks | webhook-signature-verify, webhook-replay-window, webhook-amount-match, webhook-idempotency, order-state-machine |
| STO-03 | T | Overselling, double coupon redemption, double fulfilment under concurrency | inventory-row-lock, coupon-atomic-redeem, idempotency-key-checkout |
| STO-04 | I/E | IDOR/BOLA on orders, addresses, invoices, downloads, subscriptions, quotes | central-policy-deny-default, object-level-authz |
| STO-05 | I/E | Cross-tenant access (vendor ↔ vendor, company ↔ company) | tenant-isolation-vendor, tenant-isolation-company |
| STO-06 | E | Privilege escalation customer → vendor → admin (mass assignment of role) | zod-boundary-validation (unknown fields rejected), admin-route-isolation, audit-log |
| STO-07 | S | Credential stuffing, brute force, account enumeration | argon2id-passwords, breached-password-check, rate-limit-auth, no-account-enumeration |
| STO-08 | S | Session theft / fixation | session-cookie-hardening, session-rotation, csp-nonce |
| STO-09 | S | Reset/verify token guessing or reuse | single-use-hashed-tokens |
| STO-10 | E | Admin account takeover | admin-mfa-required, rate-limit-auth, audit-log |
| STO-11 | T/I | XSS (reviews, product text, niche labels) | output-encoding, csp-nonce, DOMPurify-only HTML |
| STO-12 | T | CSRF on state-changing routes | csrf-protection, SameSite cookies |
| STO-13 | T | SQL injection | no-raw-sql (lint ban), Prisma parameterization |
| STO-14 | S/I | SSRF via supplier sync, image fetch, webhook targets | ssrf-guard |
| STO-15 | S | Open redirect after login/checkout | safe-redirects |
| STO-16 | E | Malicious upload (webshell, polyglot, oversized) | upload-hardening |
| STO-17 | I | Digital goods / license keys leaked or shared | signed-expiring-downloads, download-limits, csprng-license-keys |
| STO-18 | I | Secrets in client bundle or logs | no-secrets-in-client-bundle, env-validation-at-boot, pii-log-redaction |
| STO-19 | I | PII over-collection / unrecoverable breach | pii-minimization, field-encryption-at-rest, data-export-delete |
| STO-20 | I | Stack traces / SQL / paths in errors | generic-prod-errors |
| STO-21 | D | Abuse of checkout, coupon, OTP, license-validation endpoints | rate-limit-sensitive |
| STO-22 | R | Refunds / admin actions without trace | audit-log (append-only table, actor + before/after) |
| STO-23 | T | Card data entering the store (PCI scope creep) | pci-saq-a-hosted-payment (no card fields rendered by the store) |

## 6. Explicitly out of scope (stated honestly)

- Security of the store owner's hosting, DNS, TLS termination, database server and
  operating system. We ship guidance (SECURITY.md, launch checklist), not enforcement.
- Business-logic risks we cannot know (e.g. an owner sets a 100% discount coupon).
- Compromise of Stripe/Razorpay, GitHub or npm themselves.
- Code an owner adds after generation. Regeneration does not re-scan their edits.
- Volumetric DDoS (needs a CDN/WAF in front; documented).
- Full PCI DSS compliance — we keep the store eligible for SAQ-A; the owner still files it.
- Passing every scanner does not mean there are no vulnerabilities; it means none were found
  by those tools and tests.
