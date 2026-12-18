# Accepted-risk register

Every suppressed scanner finding and every deferred security requirement needs a row here.
CI (`pnpm check:suppressions` and `pnpm validate:modules`) fails if a suppression or a stub
module has no matching entry. Rows are removed when the risk is resolved.

## Stub modules

Every module manifest exists so the resolver and questionnaire can be built and tested against the
real catalog. Since Phase 4c only `marketplace` and `print-on-demand` remain stubs (allowed for v0.1
by the spec; decision D18). Stub modules are allowed to skip
the "threat model file exists" and "security tests exist" checks. Nothing a stub describes is
generated until it becomes `stable`.

| Key | Risk | Plan | Release impact |
|---|---|---|---|
| `module:marketplace` | Manifest only, no code is generated yet; threat model and security tests not yet written. | Becomes `stable` in Phase 4 (threat model first, then code, tests, scanners, red-team pass). | v0.1 stub allowed by spec |
| `module:print-on-demand` | Manifest only, no code is generated yet; threat model and security tests not yet written. | Becomes `stable` in Phase 4 (threat model first, then code, tests, scanners, red-team pass). | v0.1 stub allowed by spec |

## Suppressed scanner findings

| Key | Tool / rule | Location | Justification | Owner | Review by |
|---|---|---|---|---|---|
| `suppress:gitleaks:fake-test-credentials` | gitleaks allowlist (`.gitleaks.toml`, and the copy shipped in each store) | value patterns only | The test values are deliberately fake but must look like real keys to exercise validation. Only four fake-specific patterns are allowed; no path rule (gitleaks 8.30 does not honour `AND` in dir scans — RT-18). A realistic key in a test folder is still reported (verified in dir and git mode) | maintainers | v0.2 |
| `suppress:zap:10049` | ZAP baseline rule 10049 "Non-Storable Content" (informational) | all pages | Pages are rendered per request and per session (cart, account, CSRF-bound forms) and are sent with `Cache-Control: no-store` on purpose, so shared caches never store personal data. The rule reports that intended behaviour | maintainers | v0.2 |
| `suppress:zap:10031` | ZAP baseline rule 10031 "User Controllable HTML Element Attribute" (informational) | catalogue filter `<option value>` on `/products?…` | Only values from the niche pack's allowlist are reflected (`parseFilters` drops anything else) and React escapes attribute values; ZAP's own text says "potential". Reflected-XSS attempts on these parameters are covered by `core-attributes` tests and the nightly active ZAP scan | maintainers | v0.2 |
| `suppress:trivy:LGPL-3.0-or-later` | Trivy licence finding (HIGH, "restricted") on `@img/sharp-libvips-*` | `security/trivy/trivyignore.yaml` (expires 2028-06-30) | libvips is used unmodified as a dynamically loaded library through Next.js' optional `sharp` dependency; the LGPL allows this in any application. The entry names the licence, not a package, so a new LGPL dependency would also be hidden until the expiry date: review the licence report at each dependency update | maintainers | 2028-06-30 |

## Other accepted risks

| Key | Risk | Why accepted | Review by |
|---|---|---|---|
| `risk:local-race` | A local attacker with write access to the target folder could race the generator between checks and writes. | Writes use O_EXCL/O_NOFOLLOW and per-step lstat; an attacker with that access already controls the project. | v0.2 |
| `scope:store-test-setup` | The generated store's `tests/global-setup.ts` starts the Prisma CLI (`execFileSync`, argv array, no shell) to create the test database. ESLint and Semgrep allow `child_process` in exactly this file. | Test-only code; fixed arguments; never part of the running store. | v0.2 |
| `risk:csp-style-attr` | Store CSP allows `style-src-attr 'unsafe-inline'` (inline style *attributes*, not `<style>` or scripts). | Next.js' route announcer needs it; style attributes cannot execute script. Scripts are nonce-only. | v0.2 |
| `risk:ratelimit-approx` | The database rate limiter can admit one extra request per instance when two requests open a new window at the same instant. | Bounded and small; a Redis store can replace it behind the same function. | v0.2 |
| `risk:hibp-availability` | If haveibeenpwned is unreachable, sign-up and password changes fail (fail closed). | Security over availability for credential setting; disabling the check is refused in production. | v0.2 |
| `risk:dev-test-payment` | Development/test stores expose `/api/dev/test-payment` and `/checkout/test-payment`. | Both return 404 unless `APP_ENV` is development/test AND `PAYMENT_PROVIDER=test`; env validation refuses that provider in staging/production. Owner-only via policy. | v0.2 |
| `risk:effect-override` | Generated stores pin `effect` to 3.22.6 via pnpm override: Prisma 7.10.1 pins 3.20.0, affected by a high-severity ReDoS advisory (GHSA-7589-6fvf-x4pw). | Same major version; Prisma generate/validate/db push and all store tests pass with it. Remove when Prisma ships a fixed release. | each Prisma upgrade |
| `risk:ajv-codegen` | Ajv compiles our own JSON Schemas into functions with `new Function`. | Only first-party schemas are compiled; untrusted data never becomes code. Alternative (Ajv standalone precompile) revisited in Phase 5. | v0.2 |
| `risk:download-no-resume` | A download counts when the transfer starts; an interrupted download uses one of the buyer's downloads (no `Range` support). | Limits default to 5; the owner can raise a grant's limit in the database. Range support with per-grant byte accounting is planned with object storage. | v0.2 |
| `risk:upload-10mib` | Product files are limited to 10 MiB (the Next.js request-body limit when a proxy runs). Larger bodies are truncated by Next.js and then refused (unreadable multipart), never stored. | Refused, not stored; larger files need direct-to-object-storage uploads (planned). | v0.2 |
| `risk:license-key-rotation` | License-key ciphertexts use a key derived (HKDF) from `DOWNLOAD_SIGNING_SECRET`. Rotating that secret keeps validation working (hash lookup) but buyers can no longer see their keys in the library. | Documented in the store's docs/DIGITAL-GOODS.md; a dedicated, versioned encryption key is planned with key rotation support. | v0.2 |
| `risk:local-file-storage` | Digital product files are stored on the server's local disk (`STORAGE_DIR`), so a multi-instance deployment needs a shared volume. | Single-instance default; the Dockerfile declares the directory for a volume. Object storage adapter planned. | v0.2 |
| `risk:subscription-trial-abuse` | With a free trial, a physical box can be received and the plan cancelled before the first charge. The first (trial) order shows the plan price although 0 was charged. | Owner's business choice (trial length is a question, default 0); documented in the store's docs/SUBSCRIPTIONS.md; Stripe requires a card up front. | v0.2 |
| `risk:renewal-stock` | Renewal orders do not reserve stock (the payment has already been taken by the provider). | Subscription boxes are treated as made to order; the owner sees renewal orders like any other order. | v0.2 |
| `risk:deletion-provider-call` | Account deletion calls the payment provider (cancel subscriptions) inside the deletion transaction, holding a database write lock for that call. | Bounded by the provider timeout (20 s, 2 retries); rare operation; guarantees nobody is charged after deleting their account. | v0.2 |
| `risk:b2b-tiers-variants` | Wholesale tiers apply only to products without options (option lines keep the option price). | Keeps the option checks of physical-goods (RT-19/20) authoritative; per-option tiers planned. | v0.2 |
| `risk:b2b-company-approval-manual` | The store admin approves companies by judgement; there is no automated business verification (tax-ID lookup). | Pending companies get nothing business-only; approval is audited. | v0.2 |
| `risk:template-visual` | A template's CSS can change how the store looks, including hiding or restyling information. | The owner explicitly accepts a custom template after reviewing its file list; CSS cannot run code, load remote resources or change server behaviour. | v0.2 |
| `risk:niche-attributes-admin` | Niche attributes are edited in the database or seed (no admin editor yet). | Display and filters validate every value against the pack's declarations. | v0.2 |
| `risk:pay-later-manual` | Pay-later orders (COD, invoice terms) become paid only when an admin records the payment by hand; a dishonest or careless admin could mark an unpaid order paid. | Admin role + 2FA, exact total required, once per order, audited with the admin's reference; the owner chooses whether to offer pay-later at all. | v0.2 |
| `risk:cod-fraud` | Cash on delivery invites fake orders and refused parcels (return-to-origin cost). | Limits: physical goods only, INR, ≤ ₹50,000, verified e-mail, ≤ 3 unpaid COD orders per customer; cancelling releases stock. Phone/OTP verification and pincode blocklists are not built. | v0.2 |
| `risk:razorpay-webhook-window` | Razorpay signs the body but no timestamp header, so a captured, validly signed event could be replayed. | Replays are no-ops (event-id idempotency) and only for the same order and amount; events older than 72 h (signed `created_at`) are refused. | v0.2 |
| `risk:gst-scope` | The GST invoice is a printable tax invoice only: no e-invoicing (IRN/QR), e-way bills, credit notes, TDS/TCS. Shipping GST is fixed at 18% (SAC 9965). Sample products carry placeholder HSN 9999. | Documented in the store's docs/INDIA.md as the owner's responsibility; not a security control. | v0.2 |
| `risk:net-terms-collections` | Net terms check the credit limit only when an order is placed; lowering a limit does not affect existing unpaid invoices, and overdue invoices are not chased automatically. | Due dates are shown to the company and the store admin; unpaid invoices keep counting against the limit, so an overdue company cannot keep ordering on credit. | v0.2 |
| `risk:money-limit` | One amount (price, order total, credit limit) is limited to 2,147,483,647 minor units (₹2.1 crore / $21.4 million), the range of a PostgreSQL `integer`. Larger orders are refused with a clear error. | Far above typical single orders; moving money columns to `BigInt` is a schema-wide change, to be decided with the owner if needed. | v0.2 |
| `risk:guest-contact-unverified` | A guest's contact e-mail is not verified; a guest can type someone else's address. | Nothing is sent to it (the store sends no e-mail to guests); it is only shown to the admin. Guests reach only checkout and their own order. | v0.2 |
| `risk:guest-accounts-growth` | Each guest checkout creates a user row. | Created only for physical-only carts by a rate-limited route; unused guests are deleted after 7 days by `scripts/purge-guests.ts` (must be scheduled). | v0.2 |
| `risk:coupon-pending-hold` | An unpaid order holds its use of a single-use code for up to 30 minutes; a customer who changes the cart meanwhile sees "used up". | Correctness over convenience (never double-redeem); the use returns when the order expires. | v0.2 |
| `risk:public-coupon-codes` | Short, human-chosen codes (e.g. SPRING10) are guessable by design. | They are meant to be public; single-use vouchers should use the generated 60-bit codes; 5 attempts per minute per IP and per cart. | v0.2 |
| `risk:booking-refunds-manual` | A cancelled paid booking is not refunded automatically. | Audited as `module.services-booking.refund_needed`; documented in the store's docs/BOOKINGS.md. | v0.2 |
| `risk:slot-lead-time-fixed` | Delivery and booking lead times, horizons and per-customer hold limits are constants in code. | Sensible defaults; documented; owner can change the constants. | v0.2 |
| `risk:dropship-generic-adapter` | The supplier integration is a generic JSON feed; real suppliers need an adapter, and orders are placed with the supplier by hand. | Keeps untrusted-data handling in one validated path; documented in the store's docs/DROPSHIPPING.md. | v0.2 |
| `risk:dropship-dns-only-guard` | The SSRF guard checks addresses at connect time; an HTTPS proxy configured in the environment (HTTPS_PROXY) would bypass it. | Node's https module ignores proxy variables by default; documented. | v0.2 |
| `risk:cookie-prefix-secure` | Session cookies use the `__Secure-` prefix (Better Auth), not `__Host-` as the requirements table says. | No `Domain` attribute is set and `Path=/`, so the cookie is already host-only; `__Host-` would add only a browser-enforced guarantee of that. Revisit if Better Auth supports it cleanly. | v0.2 |
| `risk:csrf-origin-only` | CSRF protection is a strict Origin check on every state-changing request (missing Origin is refused) plus SameSite=Lax cookies, without a synchroniser token. | OWASP lists strict Origin verification as a primary defence; all JSON APIs require `application/json`, which cross-site forms cannot send. | v0.2 |
| `risk:invite-ttl` | Company invitations (7 days) and guest order links (30 days) live longer than the 30-minute rule for single-use tokens. | Invitations are bound to the invited, verified e-mail and single-use; guest links are read-only and show no personal data. Sign-up, reset and verification tokens are 30 minutes. | v0.2 |
