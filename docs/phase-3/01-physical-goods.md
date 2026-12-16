# Phase 3a — `physical-goods` module

Status: **complete and approved 2026-12-08** (incl. D14). Date: 2026-12-08.
Order followed: threat model → code → security tests → scanners → red-team pass.

## 1. What the module adds

| Area | What |
|---|---|
| Data model | `Variant` (own price/stock/SKU), `Address`, `ShippingMethod` (per-country or rest-of-world, flat price, free-over threshold), `Shipment`; extends `Product.variants`, `CartLine.variant`, `User.addresses`, `Order.shipments/shippingAddress/shippingMethodName` |
| Checkout | `shipping-address` (30) and `shipping-method` (40), only when the cart contains physical items |
| Pricing | Variant prices; shipping cost from the stored method and the server-side subtotal; shipping sent to Stripe as its own line item |
| Stock | Conditional decrement per variant inside the order transaction; released on expiry/cancellation |
| Routes | `GET/POST /api/account/addresses`, `GET/PATCH/DELETE /api/account/addresses/[id]`, `POST /api/admin/orders/[id]/ship` |
| Layouts | Variant picker and shipping info on product pages, shipping note in the cart, saved addresses in the account, shipping/tracking on order pages, "to ship" list in admin |
| Owner answers | `trackInventory` (stock tracked or not), `shipsInternationally` (adds a rest-of-world method) |

## 2. Core extension points added (needs your confirmation — see D14)

To let a module change pricing, stock, shipping and authorization **without editing core**, core
gained one typed extension interface, `StoreHooks` (`src/lib/hooks.ts`), declared per module with a
new optional manifest field `contributes.hooks`. Hooks run only on the server, inside core's
transactions, after core's own checks. A module can add rules and charges, but cannot skip
validation, re-pricing, step order or the state machine. Also added:
- optional layout-slot groups (pages render every `cart.*`, `account.*`, `orderDetail.*`, `admin.*` slot a module contributes)
- `src/generated/settings.ts` (the owner's follow-up answers at runtime)
- a generated seed runner (`seed` paths are now `prisma/seeds/<module>.ts`)
- `Product.kind`, `CartLine.variantId/lineKey`, `OrderLine.variantId/variantName` in the core schema

## 3. Generated example and variance diff

Profile 01 (physical · one-time · B2C · fashion) vs profile 02 (digital · one-time · B2C · courses;
`digital-goods` is still a stub, so profile 02 is core only):

| | Physical (01) | Digital (02) |
|---|---|---|
| Active modules | core, physical-goods | core |
| Data models | 18 (+ Variant, Address, ShippingMethod, Shipment) | 14 |
| Checkout | cart-review → account → **shipping-address → shipping-method** → review → payment → confirmation | cart-review → account → review → payment → confirmation |
| Layout slots | + variantPicker, shippingInfo, shippingEstimate, addresses, orderDetail.shipping, admin.shipments | core slots only |
| API routes | + 3 (addresses ×2, admin ship) | core only |
| Files | 150 | 122 (no physical-goods code at all) |
| Security test files | 13 (118 tests) | 8 (90 tests) |

End-to-end purchase on the running physical store: add "Large / Navy" ×2 (adding without an option
was refused) → address → shipping method (an injected `priceMinor` was refused, 400) → review →
pay. Order: subtotal 8000 + Express shipping 1500 = **9500**, all server-side; variant stock 3 → 1;
the order page shows the shipping address.

## 4. Security report

| Check | Result |
|---|---|
| Physical store tests | **118/118** (90 core + 28 physical incl. 4 red-team) |
| Core-only store tests (regression) | **90/90** |
| Repo tests | **417/417** (incl. new variance test) |
| Type-check (store, strict) | Clean, both stores |
| Production build + bundle secret scan | Built; 0 problems |
| Semgrep custom rules (repo + physical store) | 0 findings |
| gitleaks (repo, and store committed scope) | No leaks |
| pnpm audit (store) | No known vulnerabilities |
| ESLint (repo) | 0 errors, 37 warnings (same categories as before) |
| actionlint | Clean |
| CodeQL, Trivy, Grype, TruffleHog, public Semgrep packs, ZAP, Nuclei | Not run here; run in CI on every matrix store |

**Suppressed findings:** none.

### Abuse cases → tests
PHY-01 last-unit race on a variant (3 buyers, 1 wins) and stock release on expiry · PHY-02 variant
of another product / inactive / missing option, variant price from DB · PHY-03 injected shipping
price, wrong-country method, method before address, order without shipping steps, free threshold,
method disabled after selection, provider line items sum to total · PHY-04 address read/edit/delete
by another user (404), list scoped, foreign address at checkout · PHY-05 mass assignment, oversized
fields, bad country/postcode, address cap, bidi/markup handling · PHY-06 fulfilment: anonymous 401,
customer 403, admin without 2FA 403, admin+2FA ships with shipment + audit, unpaid order refused.

### Red-team pass (attacker re-read) — four real bugs, each proven by a failing test first
| # | Finding | Fix |
|---|---|---|
| RT-19 | Deleting a variant left its cart line without a variant, which would be charged the **cheaper base price** | Core refuses a line created for an option whose option is gone |
| RT-20 | A line added before the product gained options kept the **base price** | The module re-checks at pricing time and refuses it |
| RT-21 | Data export missed saved addresses | `exportData` hook; export includes module data |
| RT-22 | After account deletion, **full addresses stayed in finished orders** | `onAccountDeleted` hook: addresses deleted; finished orders keep only the country; paid orders awaiting delivery keep the address until shipped |

## 5. Not built in this module
Carrier rate APIs and labels, address verification, multiple warehouses, returns, admin editing of
variants and shipping methods (seeded data and the database for now), tax.

## 6. Assumptions
Shipping prices are flat per method in the store currency; "domestic" is the country of the store
locale (e.g. en-US → US).
