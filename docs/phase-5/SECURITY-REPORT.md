# Final security report — create-oecom-store v0.1.0

Date: 2026-12-09. Covers Phases 0–5 (phase reports are in `docs/phase-*/`).

## 1. What this report claims, and what it does not

This project was built with security as a first-class requirement. Every control below is
implemented in code and checked by automated tests that fail the build. Scanners run in CI.
Every module had a threat model written before its code and a red-team pass afterwards.

That is **evidence, not proof**. None of it shows the software is free of vulnerabilities. In
particular:
- **No independent audit or penetration test** has been done. The red-team passes were done by the
  same author (Claude) that wrote the code.
- **The GitHub Actions workflows have never run on GitHub.** They are validated by `actionlint`,
  and the same tools and steps were run locally where possible (section 4). The tools that could
  not run here — CodeQL, Trivy, ZAP, Nuclei, TruffleHog, OSV-Scanner, Grype, Scorecard — will
  report for the first time on the first CI run, and may find things.
- Payment providers (Stripe, Razorpay) were exercised with test doubles and signed fixtures, not
  live sandbox accounts.

Target: OWASP ASVS 4.0.3 **Level 2** for generated stores. Section 3 maps the controls; section 5
lists where the implementation deviates from the requirements.

## 2. Scope

- **Generator** (`packages/core`, `packages/cli`): resolver, questionnaire, config, composer,
  template loader (local folder or pinned GitHub commit), file writer.
- **Generated stores**:
  - Next.js 16 / React 19 / Prisma 7 / Better Auth / Stripe or Razorpay.
  - 16 stable modules (core + 15) and three templates.
  - The 12 matrix profiles in `matrix/profiles/` cover every module, both databases (SQLite for
    development, PostgreSQL for production) and both regions.
- **Not in scope:**
  - `marketplace` and `print-on-demand` (stubs, no code; D18).
  - Hosting infrastructure.
  - The owner's own changes after generation.

## 3. Controls (generated stores, ASVS L2)

Status: ✓ implemented and tested · ◐ implemented with a documented deviation (section 5).

| Area (ASVS) | Control | Status | Where / evidence |
|---|---|---|---|
| V2 Authentication | Argon2id (OWASP parameters), 12–128 characters, breached-password check (k-anonymity, fails closed) | ✓ | `lib/auth.ts`; `core-auth*` tests |
| V2 | No account enumeration (same answer and timing for known and unknown e-mails) | ✓ | Auth route wrapper; RT-14 |
| V2 | Rate limits on every credential endpoint (per IP and per e-mail), database-backed | ✓ | `core-rate-limit`; DAST probe |
| V2 | TOTP 2FA, mandatory for admin | ✓ | Policy `admin:access`; admin-route tests in every module |
| V2 | Single-use tokens ≤ 30 minutes (reset, verification) | ◐ | Verification shortened from 60 to 30 minutes in Phase 5; invitations 7 days and guest links 30 days (`risk:invite-ttl`) |
| V3 Sessions | Database sessions, 8 h, rotation on sign-in, revoked on password reset; HttpOnly, SameSite=Lax, Secure on https | ◐ | `__Secure-` prefix, not `__Host-` (`risk:cookie-prefix-secure`) |
| V4 Access control | Central deny-by-default policy; object-level checks on every resource; 404 rather than 403 for other people's objects | ✓ | `lib/policy.ts`; IDOR tests for orders, addresses, downloads, subscriptions, invoices, quotes, wishlists, bookings |
| V4 | Tenant isolation (companies), fresh membership on every request | ✓ | `b2b-experience-*`, `b2b-wholesale-*` |
| V4 | Guests (D17) refused on every non-public route unless the route opts in | ✓ | `lib/http/route.ts`; `b2c-experience-guest` |
| V4/V13 | CSRF: strict Origin check on every unsafe method; JSON-only bodies; SameSite cookies | ◐ | No synchroniser token (`risk:csrf-origin-only`); DAST probe |
| V5 Validation | Strict zod schemas (unknown fields refused), prototype keys refused, 64 KiB bodies, JSON content type | ✓ | `core-http`; DAST probe |
| V5 | Output encoding (React); no `dangerouslySetInnerHTML`; plain-text normalisation for user and supplier text | ✓ | Review, supplier and PO XSS tests |
| V5 | Safe redirects (relative paths only) | ✓ | `safeRedirect`; DAST probe |
| V6 Cryptography | CSPRNG tokens; SHA-256 at rest; HMAC-signed links with derived keys; AES-256-GCM license keys with a fixed 16-byte tag | ✓ | RT-28, RT-32 |
| V7 Errors and logging | Generic errors with request id, no stack traces; log redaction; append-only audit log for admin, auth and money actions | ✓ | `core-http`; audit assertions across modules |
| V8 Data protection | Data export and account deletion via module hooks; minimal personal data; guests' order links show no personal data | ✓ | RT-21/22; `core-account` |
| V9 Communications | HSTS on https; hosted payment pages only (PCI SAQ A) | ✓ | `proxy.ts`; payment redirect allowlist |
| V10 Malicious code | Templates are data only; no install scripts; pinned dependencies; minimum release age 24 h | ✓ | Generator tests (malicious templates) |
| V11 Business logic | Server-side pricing; integer money below the int4 limit; order state machine; idempotent checkout; conditional updates for stock, coupons, delivery windows, booking slots and credit | ✓ | Price-tampering tests; races proven on PostgreSQL (RT-30, coupons, slots) |
| V12 Files and resources | Upload hardening (magic bytes, size, random names, outside web root); signed downloads ≤ 15 min; SSRF guard on the only outbound user-influenced fetch | ✓ | `digital-goods-*`; `dropshipping-ssrf` |
| V13 API and webhooks | Signature on the raw body; replay window; amount, currency and session match; event idempotency | ◐ | Razorpay window is 72 h because it signs no timestamp (`risk:razorpay-webhook-window`) |
| V14 Configuration | Environment validated at boot (refuses weak secrets and test keys in production); nonce-based CSP; security headers; no secrets in the client bundle (build check); non-root container | ✓ | `core-env`; bundle scan; DAST probe |

**Generator (Part B).** Requirements SR-B-01 to SR-B-12 are covered by the generator tests:
- path jail and no-overwrite writes;
- fail-closed archive reader;
- pinned GitHub templates with hash checks;
- prototype-safe config;
- ReDoS timing tests;
- no shell;
- no telemetry.

SR-B-11 (provenance, signed release, SBOM) lands in this phase: `release.yml` and
`scripts/release-gate.mjs`. It has not been exercised, because nothing has been published.

## 4. Results (this environment, 2026-12-09)

| Check | Result |
|---|---|
| Repository tests | 440/440 |
| 12 generated stores × SQLite | All passing (2,360 security tests across the 12 stores; the only skips are the subscription-coupon test in stores without subscriptions) |
| 12 generated stores × PostgreSQL 16 | All passing |
| App-specific DAST probe (`scripts/dast-probe.mjs`, 46 checks), live production builds of stores 05 and 12 | 46/46 each. A unit test shows the probe fails against an insecure server |
| Package smoke test (packed tarballs installed and run through the bin symlink) | Passes (it found RT-35) |
| ESLint (security rules) | 0 errors; 43 warnings, all present before Phase 4 and reviewed (mostly non-literal file paths inside the path-jailed writer and loaders) |
| Semgrep custom rules | 0 findings |
| gitleaks | No leaks |
| `pnpm audit` (generated stores) | No known vulnerabilities |
| actionlint | Clean |
| Suppressions | 0 unjustified (`check:suppressions`); suppressed scanner findings: only the gitleaks allowlist for fake test credentials |

## 5. Deviations and accepted risks

All are listed with reasons in `docs/security/accepted-risks.md` (39 rows). The most important:

1. `__Secure-` cookie prefix instead of `__Host-`. No Domain attribute, so the cookie is still host-only.
2. CSRF uses strict Origin checks without tokens.
3. Razorpay webhooks: 72-hour window, with replays made harmless by idempotency.
4. Invitations (7 days) and guest order links (30 days) are longer-lived than 30 minutes, by design.
5. Pay-later orders are marked paid by an admin (2FA, exact amount, audited); cash on delivery
   invites fraud (limits in place).
6. One amount is capped at ₹2.1 crore / $21.4 million (PostgreSQL int4).
7. Local file storage for downloads; no resumable downloads.
8. The supplier SSRF guard can be bypassed by an explicitly configured HTTPS proxy.
9. Requirement SR-C-06 names hadolint. The Dockerfile is checked by Trivy's misconfiguration
   scanner instead; hadolint is not added.
10. Requirement SR-C-05 names Renovate. Dependabot is configured instead.

## 6. Red-team findings across the project

35 findings, all fixed, each with a regression test or check. Details are in the phase reports.

| Range | Theme |
|---|---|
| RT-1 to RT-10 | Generator: template pinning, terminal escapes, TOCTOU, ReDoS, CSS exfiltration, config tampering, prototype pollution, archive bombs, Windows paths |
| RT-11 to RT-18 | Core: log redaction, review-before-payment, boot hang, account enumeration, middleware bypass class, gitleaks allowlist hiding secrets |
| RT-19 to RT-28 | Modules: variant pricing, data export and deletion gaps, download CSP and HEAD consumption, subscription event ordering, approval bound to checkout details, non-canonical signatures |
| RT-29 to RT-34 | Money and concurrency: payable checkout after switching to COD, credit-limit race (PostgreSQL only), int4 overflow, truncated GCM tags, flaky tamper tests, supplier SKU collisions |
| RT-35 | Release: the CLI did not run when started through the `node_modules/.bin` symlink (`npm create`), because its entry check compared non-resolved paths |

Phase 4b showed that SQLite-only testing hides race conditions. RT-30 appeared only on
PostgreSQL, which is why CI now runs every store's tests on both databases.

## 7. Before using a generated store in production

1. Let the CI workflows run once on GitHub and fix what CodeQL, Trivy, ZAP and Nuclei report.
2. Commission an independent penetration test of a store built from your real configuration.
3. Work through the store's `docs/PRE-LAUNCH-CHECKLIST.md`:
   - live payment keys and webhooks;
   - PostgreSQL over TLS;
   - admin 2FA;
   - scheduled jobs;
   - backups;
   - removing the sample data.
4. Keep dependencies updated (Dependabot), and re-run the store's tests on PostgreSQL after every
   upgrade.
