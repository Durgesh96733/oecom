# Phase 4c — remaining modules

Status: **complete**. Date: 2026-12-09.

Decisions:
- D17 (guest checkout and discounts) was approved by the owner on 2026-12-09.
- D18 (v0.1 scope) was decided by Claude, after the owner asked Claude to decide from here on.

The owner was not available to approve this phase, so work continued into Phase 5.

## 1. What was built

| Module | What |
|---|---|
| `b2c-experience` | **Reviews** by verified buyers only: one per product, plain text, moderated before publishing by default, first name and initial shown. **Wishlist**: private. **Guest checkout** for physical-only carts: a temporary Better Auth anonymous account, refused on every non-public route unless the route opts in, never merged into another account, with an HMAC-signed 30-day order-status link that shows no address or e-mail. **Promo codes**: percent or fixed, minimum spend, end date, usage limit, once per customer, random 60-bit codes; computed only on the server, split across lines before tax, redeemed atomically, given back when an unpaid order is released. Not for subscriptions |
| `perishable-goods` | Best-before dates: items within a day of the date are not sold, and an order is refused if an item would expire before its delivery window. A no-returns notice. Optional delivery windows with fixed capacity, taken atomically; at most 2 held per customer; released when an order expires |
| `services-booking` | Slots per service, created in runs with the owner's length and buffer. One service per order, quantity 1. Places are taken atomically; bookings are held until paid. Customers can move or cancel their own bookings up to 24 h ahead; a cancelled paid booking is flagged for a manual refund. At most 2 held bookings per customer |
| `dropshipping` | Supplier feed sync through an SSRF-guarded HTTPS JSON adapter. Every DNS answer is checked at connect time, redirects are not followed, and responses are capped at 15 s, 5 MiB and 5,000 items. Each item is validated; text is made plain. The feed sets **only** cost, stock and shipping days. New SKUs arrive as inactive drafts; a product whose cost reaches its price is paused. The admin sees paid orders to place with the supplier. "Sync now" is admin + 2FA |

### Core changes (D17)
- `Actor.guest`, and a `guests: true` opt-in for routes. Guests are never admins and never "verified".
- Better Auth anonymous plugin. Its own endpoints are blocked; placeholder e-mails are on `.invalid` and `sendMail` refuses them.
- Carts left by a guest are handed to the next holder with their checkout data wiped.
- Discounts: the `discount` hook, `allocate()`, and `discountMinor` on orders and lines. Provider line items use net amounts, and GST invoices use the discounted values.
- New hooks: `onOrderReleased`, `isRecurringProduct`, `guestCheckout`.
- `STORE_TIME_ZONE`, with a default per country.
- Store tests can run on PostgreSQL (since 4b). The whole 4c matrix was run on both databases.

### D18: not built in v0.1
`marketplace` and `print-on-demand` stay stubs, as the spec allows. Their profiles (08 and 09)
generate the rest of the store and show a warning.

## 2. Security report

| Check | Result |
|---|---|
| Repo tests | 439/439 |
| All 12 matrix stores, SQLite | 01: 164 · 02: 175 · 03: 147 · 04: 234 · 05: 208 · 06: 258 · 07: 181 · 08: 164 · 09: 164 · 10: 256 · 11: 173 · 12: 236 — all passing. The 1 skip in some stores is the subscriptions coupon test, which has no subscriptions there |
| All 12 matrix stores, PostgreSQL 16 | Same counts, all passing |
| Races proved on PostgreSQL | Last coupon use: without the conditional update, the race test fails 3/3 runs on PostgreSQL. On SQLite the transaction lock hides the race, so a stale-read unit test covers the conditional directly |
| Mutation checks (protection removed → a test must fail) | 23 protections checked across the four modules, all detected. **b2c**: coupon conditional, coupon attempt limit, coupon release, "code no longer applies" guard, guest route kind check, guest route refusal, guest-is-never-admin, blocked anonymous endpoints, cart handover reset, review buyer check, wishlist owner check. **Perishable**: slot conditional, best-before vs window, hold limit, place give-back, best-before on add. **Services**: slot conditional, slot belongs to the service, booking owner policy, 24 h cut-off, hold limit, place give-back. **Dropshipping**: DNS check of all answers, metadata range, redirects, price never synced, margin pause, tag stripping |
| Seeding (01, 03, 04, 07, 12), production builds (03, 12) | Clean |
| Live run (store 12, India) | Promo code WELCOME10, then guest checkout, then delivery window "Thu, 10 Dec, 14:30–17:30" (IST), then payment. The order has a 10% discount split across lines and the coupon use counted. The signed status link works without a session and shows no address; a tampered link gives 404; guest data export gives 403 |
| ESLint | 0 errors. 43 warnings; 42 are from before this phase, and 1 is a test fixture with a deliberate bidi character |
| Semgrep custom rules, gitleaks, `pnpm audit` (12), actionlint | 0 / no leaks / no known vulnerabilities / clean |
| Not run here | Public Semgrep packs, CodeQL, Trivy, ZAP, Nuclei (Phase 5 CI) |

**Suppressed findings: none.** Two `no-control-regex` suppressions were caught by
`check:suppressions`. They were removed by rewriting the code, not justified.

### Red-team findings (all fixed)
| Id | Finding | Fix |
|---|---|---|
| RT-32 | License-key decryption (Phase 3) accepted truncated AES-GCM tags of 4 bytes or more. Node allows them unless the tag length is fixed, which makes forgery easier | `authTagLength: 16`, plus a test |
| RT-33 | Two "tampered value" tests could pass by chance: changing the last base64 character can alter only padding bits | They now tamper in the middle |
| RT-34 | Supplier SKUs differing only in punctuation or case produced the same slug. One bad item aborted the whole sync and left it "running", which blocked syncs for 5 minutes | Hash suffix on slugs; per-item failures are counted, never abort the run |
| — | Design catch before code: clearing the coupon at order time would have charged full price when switching an unpaid order to cash on delivery | The code is kept until the order is paid or confirmed as pay-later |
| — | Design catch: automatic guest-to-account linking would move one person's orders into another account on a shared computer | No linking; carts are handed over without their checkout data |

## 3. Assumptions
- Guests get no e-mails because core sends no order e-mails to anyone yet.
- Slot and window times are displayed in the store time zone and stored in UTC.
- The supplier feed format is generic; real suppliers need an adapter.

## 4. Accepted risks (new)
- `risk:guest-contact-unverified`
- `risk:guest-accounts-growth`
- `risk:coupon-pending-hold`
- `risk:public-coupon-codes`
- `risk:booking-refunds-manual`
- `risk:slot-lead-time-fixed`
- `risk:dropship-generic-adapter`
- `risk:dropship-dns-only-guard`

Removed: the stub rows for the four modules built in this phase.

## 5. Not built
- Marketplace and print-on-demand (D18).
- E-mail notifications.
- Guest-to-account linking.
- Automatic refunds.
- Supplier order forwarding.
- Staff calendars and calendar sync.
- Batch or lot tracking.
- Gift cards.
- Stacking of several promo codes.
