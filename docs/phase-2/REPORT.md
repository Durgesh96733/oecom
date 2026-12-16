# Phase 2 Report — Composition engine, base app, checkout engine, authz, headers, env, rate limiting

Status: **complete, awaiting approval to start Phase 3.** Date: 2026-12-07.

## 1. What was built

### Generator
| Area | Where | Notes |
|---|---|---|
| Composition engine | `packages/core/src/compose/compose.ts` | Layering: core → other active modules → niche → overrides. Only **stable** modules contribute code (stubs add nothing, so no dead code). Two modules writing one path is an error. `.tpl` files rendered with escaping chosen by target type; everything else copied verbatim. All output goes through the Phase 1 path jail and write plan |
| Prisma merge (D6) | `compose/prisma.ts` | Fragments may only contain `model`/`enum` blocks; `extends` adds fields; duplicates/unknown targets fail. One schema per provider (SQLite dev, PostgreSQL prod); both validated by `prisma validate` |
| Generated registries | `src/generated/*` in the store | Checkout pipeline + server step handlers, layout slots, active/planned modules, feature list, security-control list, env declarations |
| CLI | `packages/cli` | Now writes the full project plus a dev-only `.env` (fresh random `AUTH_SECRET`), then installs with scripts off and runs `prisma generate`, `db push`, seed (D7). `--skip-install` added |
| Fixture regeneration | `scripts/regenerate-fixtures.ts` | Matrix profiles and examples are derived data; the CLI refuses stale ones (this caught the `core` status change) |

### Base app = the `core` module (now **stable**)
Threat model first: `modules/core/docs/threats/core.md` (STRIDE, 16 abuse cases).

| Control | Implementation |
|---|---|
| Central authorization, deny by default | `src/lib/policy.ts`: one `authorize(actor, action, resource)`; unknown actions denied; object reads answer 404 so other users' objects can't be probed |
| Route wrapper | `src/lib/http/route.ts`: every API handler declares access + rate-limit class; strict zod bodies; CSRF origin check; 64 KiB body cap; prototype-key rejection; generic errors with request id |
| Security headers | `src/proxy.ts` (Next 16 "proxy", formerly middleware): fresh nonce per request, `script-src 'nonce' 'strict-dynamic'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, HSTS on https; static headers in `next.config.ts`; `X-Powered-By` off |
| Env validation | `src/lib/env.ts` + `src/instrumentation.ts`: rules from module manifests plus cross-field rules (https, PostgreSQL, live Stripe keys and real e-mail in production; weak/placeholder secrets refused). The process **exits 1** on any problem |
| Rate limiting | `src/lib/rate-limit.ts`: DB-backed, hashed keys, classes `auth` 5/min, `strict` 10/min, `standard` 60/min; per IP and per e-mail on credential endpoints |
| Auth (D2) | Better Auth: Argon2id (OWASP params), 12–128 char passwords, breached-password check, required e-mail verification, no auto sign-in, 8 h DB sessions, Secure/HttpOnly/SameSite cookies, TOTP 2FA, `role` not user-settable, telemetry off. Sign-up answers identically for new and registered addresses, with equalised timing |
| Money & pricing | Integer minor units with overflow checks; totals computed only in `pricing.ts` from the DB |
| Checkout engine | Pipeline is data; the server enforces step order, strict step input, progress reset on cart change, re-pricing inside the order transaction, conditional stock decrement, one order per cart version (idempotency key) |
| Payments | Stripe hosted Checkout (SAQ-A) + dev/test-only simulated provider. Webhooks: signature on raw body, 300 s tolerance, provider/session/amount/currency must match, unique event id, compare-and-set state machine |
| Order state machine | `src/lib/orders.ts`; illegal transitions rejected and audited |
| Audit log | Sign-ins, sign-ups, orders, state changes, rejected payments, exports, deletions, denied admin access |
| Privacy | Data export and account deletion endpoints; redacting logger; cart tokens and audit IPs hashed |
| Admin | `(admin)` route group: role **and** 2FA required, else 404 + audit. No default admin: `scripts/make-admin.ts` promotes a verified account and revokes its sessions |
| Ops | Non-root Dockerfile, `SECURITY.md`, `docs/PRE-LAUNCH-CHECKLIST.md`, order-expiry script, health endpoint |

## 2. Verification

| Check | Result |
|---|---|
| Repo tests | **411 passed** (incl. new composer/merge tests) |
| Generated store security tests (8 files, 16 abuse cases) | **90 passed** on profile 01 and again on profile 05 |
| Store type-check (`tsc --strict`, `noUncheckedIndexedAccess`) | Clean |
| Store production build + client-bundle secret scan | Built; **0** secret values / server-only markers in browser files |
| End-to-end purchase over HTTP (running server) | sign-up → verification link → sign-in → add 2 items → tamper attempt (400) → 3 steps → place order → simulated payment → order `paid`, total 7000 = 2 × 3500, stock 40 → 38 |
| Boot with `AUTH_SECRET=changeme` | Refused, exit code 1, names the variable, never echoes the value |
| Live response headers | CSP with nonce, nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy, COOP, CORP; no X-Powered-By |
| `/admin` as anonymous and as customer | 404 both |
| Cross-site POST | 403 |

### Scanners
| Scanner | Ran here? | Result |
|---|---|---|
| ESLint (repo incl. module code) | Yes | 0 errors, 36 warnings (non-literal fs paths and hand-reviewed regexes) |
| Semgrep custom rules — repo and generated store | Yes | 0 findings; rule fixture 13/13 |
| gitleaks — repo | Yes | No leaks |
| gitleaks — generated store, committed scope | Yes | 0, with an allowlist for four fake-value patterns only. A realistic key planted in `tests/` is still reported (verified in both dir and git mode, repo and store). `.env` and `.next/` are gitignored and excluded by scanning what git would commit |
| pnpm audit — repo / store | Yes | Repo 0. Store: **1 high found** (`effect` ReDoS via Prisma CLI) → fixed with a pnpm override → 0 |
| actionlint | Yes | Clean; every action SHA-pinned |
| Semgrep public packs, CodeQL, TruffleHog, Trivy, Syft+Grype, OSV, Scorecard | No (need GitHub / blocked hosts) | All wired, now also against **every** generated matrix store |
| ZAP baseline + Nuclei (DAST) | No (no Docker here) | Job now builds and starts a real store; ZAP full scan nightly (D8) |

**Suppressed findings:** none inline. Scoped exceptions, each in `accepted-risks.md`: the store's test setup may start the Prisma CLI; the gitleaks fake-credential allowlist.

## 3. Red-team pass

| # | Finding | Fix |
|---|---|---|
| RT-11 | Log redactor missed `Bearer <token>` (space after "Bearer") — caught by a test | Regex fixed; test kept |
| RT-12 | Phase 0 pipeline put **review after payment**: terms would be accepted after paying | `review` moved to order 58, before payment |
| RT-13 | Invalid config made the server **hang** instead of exiting | `process.exit(1)` in instrumentation |
| RT-14 | Better Auth's default sign-up reveals registered e-mails ("user already exists") | Identical 200 response, dummy Argon2 work for timing, notification mail to the real owner |
| RT-15 | Breached-password check fails **closed** (threat model said open) | Documentation corrected; accepted as a security-over-availability trade-off |
| RT-16 | Transitive `effect` ReDoS advisory | pnpm override to a fixed version; tracked |
| RT-18 | My first gitleaks allowlist used `paths` + `condition = "AND"`; gitleaks 8.30 ignores `AND` in dir scans, so it would have hidden **every** secret in test folders. I had reported it as narrow after checking git mode only | Replaced with value-specific patterns and no path rule; re-verified with a planted key in both modes |
| RT-17 | Authorization in middleware can be bypassed (Next.js CVE-2025-29927 class) | No authorization in `proxy.ts`; every route and page checks policy itself |
| — | Attempts that were already blocked (all have tests) | price/total/currency fields, negative/fractional/huge quantities, mass-assigned role and userId, IDOR on orders/carts/exports, admin without 2FA, CSRF with foreign/no origin, 9 open-redirect forms, XSS in product names, forged/missing/stale/tampered/replayed/concurrent webhooks, amount/currency/session/order mismatches, out-of-order failure after success, last-unit race (3 buyers), double submit, step skipping, prototype keys, oversized bodies, wrong content type, leaking internal errors, brute force, enumeration, unverified sign-in |

## 4. Changes against earlier plans

1. The base app lives in `modules/core/files/` (it *is* the core module), not `base-app/`.
2. Checkout order: `review` (58) now comes before `payment` (60).
3. Module schema: new env validators (`app-url`, `db-url`, `app-env`, `payment-provider`, `email-provider`).
4. The generator writes a development-only `.env` with a random secret (gitignored).
5. Generated stores do not ship ESLint; the repository's Semgrep rules and CI checks scan every generated store instead (keeps store dependencies small).
6. During testing, Prisma's own safety check blocked a `--force-reset` in my test setup. I did not work around it; the test setup now deletes its throwaway folder and never needs a reset.

## 5. Not built yet (honest scope)

- **All 12 profiles currently generate the same app.** Only `core` is stable; the variance in features, data model, checkout and layouts arrives as Phase 3 makes physical, digital, subscriptions and b2b stable. The resolver already produces different plans (Phase 1); composition will follow them.
- Guest checkout, shipping, tax, discounts, product images/upload, admin editing (admin is a read-only overview), e-mail resend UI, Razorpay, templates.
- **PostgreSQL path not exercised**: the PostgreSQL schema validates, but no Postgres server is available here; CI should add a Postgres service (Phase 5).
- Docker image not built here (no Docker); Lighthouse not measured.
- Stripe test-mode purchase not run (needs your Stripe test keys and Stripe's network); the webhook path is fully tested offline with Stripe's own signing helper.

## 6. Risks carried forward

| Risk | Plan |
|---|---|
| First CI run may surface findings from scanners I couldn't run | Review the first run before or at the start of Phase 3 |
| Next.js / Better Auth / Prisma upgrades | Exact pins; Dependabot; the full matrix runs on every update |
| `effect` override | Remove when Prisma ships a fixed stable release |
| Breached-password API outage blocks sign-up | Accepted (`risk:hibp-availability`) |
