# Changelog

## Unreleased

### First CI run fixes — 2026-12-18
- CI: gitleaks download kept its release name so the checksum check can find it (blocked the secrets job and all 12 store jobs); gitleaks now downloads outside the scanned checkout
- Stores: `script-src` drops `'strict-dynamic'` (ZAP "CSP: Wildcard Directive": it lets nonced scripts load any origin); same-origin chunks and nonced inline scripts only
- Stores: `Cross-Origin-Embedder-Policy: require-corp` (ZAP 90004, Spectre isolation)
- ZAP: rules 10049 and 10031 ignored with recorded justifications

### Phase 5 — 2026-12-09
- DAST: `scripts/dast-probe.mjs` (46 app-specific black-box checks; self-tested against an insecure server) added to CI next to ZAP and Nuclei, now on all 12 matrix stores
- Release: `release.yml` publishes `@oecom/core` and `@oecom/create-store` with npm provenance after a release gate (`scripts/release-gate.mjs`), with a CycloneDX SBOM on the GitHub release; `scripts/package-smoke.sh` installs the packed tarballs and generates a store through the bin symlink (CI job)
- RT-35: the CLI did not start when run through `npm create` / `npx` (entry check compared a symlink path); fixed with real paths
- E-mail verification links now expire after 30 minutes (was 60)
- Docs: user guide, generated module catalogue (`docs/MODULES.md`, checked in CI), final security report

### Phase 4c — 2026-12-09
- `b2c-experience` stable (D17): reviews by verified buyers with moderation; wishlists; guest checkout for physical-only carts (temporary Better Auth anonymous accounts, never merged, signed order-status links); promo codes (percent/fixed, minimum spend, limits, once per customer) split across order lines before tax, redeemed atomically
- `perishable-goods` stable: best-before dates, no-returns notice, delivery windows with capacity
- `services-booking` stable: slots per service, atomic booking, holds until paid, reschedule/cancel up to 24 h ahead
- `dropshipping` stable: supplier feed sync (SSRF-guarded HTTPS JSON adapter), drafts for new SKUs, never changes retail prices, pauses products sold below cost
- Core: guest actors (refused on non-public routes unless opted in), discounts (`discount` hook, `allocate()`), `onOrderReleased`, `isRecurringProduct`, `guestCheckout` hooks, `STORE_TIME_ZONE`
- Red-team fixes: RT-32 truncated AES-GCM tags accepted for license keys; RT-33 flaky tamper tests (could pass by chance); RT-34 colliding supplier SKUs aborted the sync and left it "running"

### Phase 4b — 2026-12-08
- `region-in` stable (D16): INR/en-IN defaults, Razorpay hosted payment links (signed webhooks, 72 h age limit, fixed API host, `rzp.io` redirects only), cash on delivery with limits, GST-inclusive prices, CGST/SGST/IGST tax invoices with per-financial-year numbering, GSTIN checkout step
- `b2b-wholesale`: net payment terms (Net 15/30/60) within a store-admin-set credit limit
- Core: shared pay-later states (`confirmed_unpaid`, `shipped_unpaid`), payment-method choice at checkout, admin "record payment" (2FA, exact amount, once) and cancel; `offlinePayment` and `paymentProvider` hooks; `closeCheckout` on providers
- Store tests can run on PostgreSQL (`TEST_DATABASE_URL`); CI now runs every matrix store's tests on SQLite **and** PostgreSQL
- Sample prices scaled to the store currency (no more ₹22 earbuds)
- Red-team fixes RT-29 (switching to COD left the online checkout payable), RT-30 (parallel invoice-terms orders could exceed the credit limit), RT-31 (amounts above int4 caused database errors on PostgreSQL; `MAX_MINOR` lowered), GST invoice date no longer moves when the order changes

### Phase 4a — 2026-12-08
- Templates are applied: tokens, stylesheets, fonts, images and layout variants (home, catalog, product page, cart, account); three built-ins (Atelier, Forge, Market) validated like custom templates; recommendation by profile; integrity re-checked on regeneration
- Niche packs stable (generic, fashion, electronics, courses, pet care): declared product attributes, catalog filters, fitting sample data; shared, tested logic in core
- Template validator resolves `url()` relative to the stylesheet and requires the file to exist
- Fixed: digital delivery note never shown on product pages (Phase 3b)

### Phase 3d — 2026-12-08
- `b2b-experience` stable: store-approved company accounts, roles, hashed single-use invitations, PO step, company orders, invoices, reorder
- `b2b-wholesale` stable: tier prices with MOQ, 10,000-unit lines, approvals bound to cart + total + checkout details, quotes priced by the store and accepted by company approvers
- Core: buyer-aware pricing and step facts, `adjustLine` (price can only go down), `beforePlaceOrder`, reusable order creation/payment, `checkout.*` slots; money overflow → 400
- Fixed: cart quantity buttons ignored product options (pre-existing)
- Red-team fixes RT-27 (approved order could change ship-to before paying), RT-28 (non-canonical download-token encodings accepted)
- Net payment terms deferred to Phase 4 (question removed)

### Phase 3c — 2026-12-08
- `subscriptions` stable (D15): plan products through the normal checkout, recurring billing via Stripe, renewal orders, cancel/resume at period end, hosted card update, cancellation on account deletion
- Core: recurring checkout, subscription/renewal provider events and hooks, `isAllowedBillingRedirect`; `physical-goods` copies the address to renewal orders
- Red-team fixes RT-25 (late `incomplete` event reverted a paid subscription), RT-26 (paid plan order without a provider subscription blocked the webhook)

### Phase 3b — 2026-12-08
- `digital-goods` stable: private file storage, signed user-bound expiring download links, atomic download limits, optional license keys (hashed + encrypted), admin uploads with content-based type checks, customer library
- Core: `onOrderPaid` hook, namespaced module audit actions, strict no-HTML CSP on all `/api/*` responses
- Supply chain: `minimumReleaseAge` (24 h) in the generator and every store; pins moved to mature versions (next 16.5.0, better-auth 1.7.29, typescript-eslint 8.74.0)
- Fixed: Docker build stage failed for stores with module secrets (generated `docker/build.env`; CI now builds the image)
- Red-team fixes RT-23 (route CSP overwritten by proxy), RT-24 (HEAD requests used up downloads)

### Phase 3a — 2026-12-08
- `physical-goods` stable: variants, addresses, shipping zones/methods, shipping checkout steps, shipments and admin fulfilment
- Core extension hooks (D14), optional slot groups, generated settings and seed runner
- Red-team fixes RT-19..22 (variant price fallbacks, export completeness, address erasure on account deletion)

### Phase 2 — 2026-12-07
- Composition engine: layered module merge, Prisma fragment merge (SQLite + PostgreSQL), generated checkout pipeline, layout slots, env declarations
- `core` module stable: Next.js 16 store with central deny-by-default authorization, route wrapper (CSRF, rate limits, strict validation, generic errors), nonce CSP and security headers, env validation that refuses to boot, Better Auth (Argon2id, 2FA, enumeration-safe sign-up), server-side pricing, checkout engine with idempotency and atomic stock, Stripe hosted Checkout + verified idempotent webhooks, order state machine, audit log, data export/deletion
- 90 security tests in every generated store; CI generates, tests, builds and scans all 12 matrix profiles; DAST job enabled

### Phase 1 — 2026-12-07
- Resolution engine (`resolveProfile`), combination rules, follow-up validation
- Questionnaire (core axes + module follow-ups), `--yes`, `--config`, `--dry-run`
- `store.config.json` build / load with tamper detection
- Generator security: path jail, safe writer, template loader (local + GitHub@SHA) with fail-closed tar reader, logic-less renderer, no-shell process runner
- 18 module manifests (all `stub`), 12 matrix profiles
- CI security pipeline skeleton: Semgrep, CodeQL, gitleaks, TruffleHog, pnpm audit, OSV-Scanner, Trivy, Syft + Grype, dependency review, Scorecard, DAST placeholder
