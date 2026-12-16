# Threat model — `core` (base app)

Written before the code (Phase 2). Scope: everything every generated store contains — catalog,
cart, checkout engine, hosted payment, orders, accounts (Better Auth), admin route group, central
authorization, rate limiting, security headers, env validation, audit log, data export/delete.

## Assets

Order totals and payment status · customer accounts, sessions, PII (name, email, addresses) ·
admin capability · provider secrets (database URL, auth secret, Stripe keys, webhook secret) ·
audit log integrity · stock levels.

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Browser (anonymous / customer) | Route handlers & server actions | cart lines, checkout input, credentials, profile edits | zod `.strict()` at the boundary, CSRF origin check, rate limit, policy check |
| Stripe | `/api/webhooks/payments` | payment events | signature on raw body, timestamp tolerance, amount + currency + order match, unique event id |
| Admin browser | `(admin)` route group | catalog, order status, refunds | admin role + MFA enrolled + verified this session, strict rate limit, audit log |
| Store server | Database | all state | Prisma query builders only (raw SQL banned), transactions for money and stock |
| Store server | Stripe API | checkout session creation | server-computed amounts only; idempotency key per order |

## Spoofing

| Threat | Mitigation | Test |
|---|---|---|
| Credential stuffing / brute force on sign-in, sign-up, reset | Better Auth rate limits + our DB-backed limiter (`auth` class: 5/min/IP+email); Argon2id; breached-password check (k-anonymity range API; **fails closed** — if the API is unreachable, sign-up and password changes are refused rather than skipping the check) | `core-auth-abuse` |
| Account enumeration via different errors or timing | Identical messages and status codes for unknown email vs wrong password; reset always answers "if the account exists…" | `core-auth-abuse` |
| Forged payment webhook | `stripe.webhooks.constructEvent` on the raw body with the endpoint secret; reject without signature | `core-webhooks` |
| Session theft | `__Secure-`/`__Host-` HttpOnly, Secure, SameSite=Lax cookies; 8h absolute / 1h idle sessions; nonce CSP blocks injected script | `core-headers` |
| Admin takeover with a stolen password | Admin routes require TOTP 2FA enabled **and** verified on the current session | `core-admin-takeover` |
| Open redirect after sign-in (`?next=https://evil`) | `safeRedirect()` accepts only same-origin relative paths | `core-open-redirect` |

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Client changes price, total, currency, discount | Request schemas contain only product id, variant id, quantity. Totals are recomputed from the DB in `pricing.ts` at every step and again inside the order-creation transaction | `core-price-tampering` |
| Negative, zero, fractional, huge quantities; integer overflow | `Quantity` = int 1–99; money is integer minor units with `Number.isSafeInteger` checks on every operation | `core-quantity-bounds` |
| Replayed / duplicated / out-of-order webhook | Stripe timestamp tolerance (300 s); `PaymentEvent.providerEventId` unique; processing in one transaction; order state machine rejects illegal transitions | `core-webhooks`, `core-order-state` |
| Webhook for a different amount/currency/order | Event's amount, currency and `metadata.orderId` must equal the stored order, else rejected and audited | `core-webhooks` |
| Mass assignment (`role: "admin"` in a profile update) | `.strict()` schemas reject unknown fields; role changes only via admin action | `core-privilege-escalation` |
| CSRF on state-changing routes | `Origin` (or `Referer`) must equal `APP_URL` for POST/PUT/PATCH/DELETE; SameSite cookies; server actions also checked | `core-csrf` |
| SQL injection | Prisma query builders; `$queryRaw` banned by lint + Semgrep | static gates |
| Overselling under concurrency | Stock decremented with a conditional update (`stock >= qty`) inside the order transaction; zero rows updated → abort | `core-oversell` |

## Repudiation

| Threat | Mitigation | Test |
|---|---|---|
| Admin denies changing an order or issuing a refund | Append-only `AuditLog` (actor, action, target, before/after, IP hash, time) written in the same transaction as the change | `core-order-state` |
| Disputed payment state | Every webhook event stored with provider id and outcome | `core-webhooks` |

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| IDOR: reading another customer's order / address / export | Central `authorize()` deny-by-default with object-level ownership rules; queries scoped by owner | `core-idor` |
| Secrets in the client bundle | All secrets read only in `server-only` modules; build step scans `.next/static` for every secret env value and server-only markers | `core-secret-leak` |
| Stack traces / SQL in responses | `withRoute()` catches everything and returns `{ error: "…" , requestId }`; details only in server logs | `core-generic-errors` |
| PII or tokens in logs | Redacting logger (email, token, password, authorization, cookie, address fields) | `core-log-redaction` |
| Clickjacking, MIME sniffing, referrer leaks | `frame-ancestors 'none'`, nosniff, strict-origin-when-cross-origin, Permissions-Policy, HSTS (prod) | `core-headers` |

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| Flooding checkout, sign-in, export, coupon endpoints | DB-backed fixed-window limiter per IP and per account; `strict` class for checkout/export | `core-rate-limit` |
| Huge request bodies | Body size capped (64 KiB JSON) before parsing | `core-generic-errors` |
| Abandoned orders locking stock | Stock is only decremented when the order is created right before redirecting to payment; unpaid orders expire after 30 min and release stock (job hook documented; Phase 3 schedules it) | documented |

## Elevation of privilege

| Threat | Mitigation | Test |
|---|---|---|
| Customer reaches admin routes | `(admin)` route group guard + policy check on every admin action; deny by default | `core-privilege-escalation` |
| Route added without authorization | `withRoute()` requires an explicit `access` and `policy`; Semgrep/ESLint flag route handlers not wrapped | `core-privilege-escalation` (+ lint) |
| App starts with weak / missing secrets | `env.ts` zod schema validated at boot: `AUTH_SECRET` ≥ 32 chars and not a placeholder, Stripe keys well-formed, test-mode keys refused when `APP_ENV=production` | `core-env` |

## Pay-later orders (Phase 4b, D16)

Shared by cash on delivery (region-in) and net payment terms (b2b-wholesale). New states:
`confirmed_unpaid` (accepted, stock reserved, no expiry) and `shipped_unpaid`.

| Threat | Mitigation | Test |
|---|---|---|
| Customer chooses a pay-later method they are not entitled to (sends `method` in the body) | Only methods offered by an active module; the module's eligibility check runs inside the order transaction with the server-priced cart; unknown method → 400 | `core-offline-payments` |
| Goods delivered/accessed before payment where that is unsafe (downloads, subscriptions) | Recurring checkouts never pay later; "order paid" hooks (download grants…) run only when the payment is recorded | `core-offline-payments` |
| Customer or staff without 2FA records a payment | Admin route (role + 2FA), audited | `core-offline-payments` |
| Payment recorded twice, or for a different amount | Amount must equal the order total; compare-and-set transition; one offline payment event per order (unique id) | `core-offline-payments` |
| Pay-later orders lock up stock | Per-method caps in the modules; admin cancellation releases stock | `core-offline-payments` |
| Pay-later order of another customer read | Same owner policy as any order | `core-authz` |
| Customer switches to pay-later and then also pays the still-open online checkout (RT-29) | The online checkout is closed at the provider first (`closeCheckout`: Stripe session expired, Razorpay link cancelled); if that cannot be confirmed, the switch is refused and nothing changes | `region-in-cod`, `region-in-webhook` |
| Money arrives for an order that is no longer payable | Rejected as before, and now audited as `payment.refund_needed` (plus an error log) so it is refunded rather than lost | `region-in-webhook` |
| Amount larger than a PostgreSQL `integer` (RT-31) | `MAX_MINOR` = 2,147,483,647: every stored amount is checked against it before the database sees it; store tests now also run on PostgreSQL in CI | `core-price-tampering`, CI |

## Out of scope / accepted for Phase 2

- Hosting, TLS termination, database hardening (documented in the store's SECURITY.md checklist).
- Payment-provider compromise.
- Distributed rate limiting across many server instances: the DB limiter is correct across
  instances that share the database, but adds a write per request; a Redis store can be plugged in.
- Breached-password API outage blocks sign-up and password changes (fail closed, Better Auth behaviour). Availability trade-off accepted; `HIBP_CHECK=false` is refused in production.
