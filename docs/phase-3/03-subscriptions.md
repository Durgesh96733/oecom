# Phase 3c — `subscriptions` module

Status: **complete and approved 2026-12-08**. Design: decision **D15** (approved
before code). Order followed: threat model (`modules/subscriptions/docs/threats/subscriptions.md`)
→ code → security tests → scanners → red-team pass.

## 1. What the module adds

| Area | What |
|---|---|
| Data model | `Plan` (product ↔ interval monthly/quarterly/yearly, group, active), `Subscription` (local mirror: provider ids, status, cancel flag, period end, recurring amount, last event time); extends `Product.plan`, `User.subscriptions`, `Order.subscriptionId` |
| Checkout | **No new step.** A plan product goes through the normal cart/checkout, alone, quantity 1 (checked when added and inside the order transaction). Physical boxes get the shipping steps; shipping is billed every period |
| Billing | The provider bills each interval. The recurring checkout is built from the plan row, the server-priced order and the owner's trial setting |
| Renewals | Each paid renewal invoice (must match a local subscription, amount and currency) creates **one paid order** keyed by invoice id, with the original lines and (physical stores) the original address, then runs every module's "order paid" logic (e.g. digital download grants) |
| State | Status/cancel flag/period end mirrored from provider events, applied in event-time order |
| Self-service | Account page: cancel at period end, resume, "Update card" (Stripe's hosted page, payment-method flow only). Admin: counts by status and recent subscriptions |
| Account deletion | Cancels live subscriptions at the provider first; if that fails, the deletion is refused |
| Owner answers | `billingIntervals` (which sample plans are seeded), `trialDays` (0–90) |
| Docs in the store | `docs/SUBSCRIPTIONS.md`: required Stripe webhook events, portal setup, retries, trial warning |

## 2. Core changes (D15)

| Change | Notes |
|---|---|
| `CheckoutRequest.recurring` → Stripe `mode: "subscription"` with recurring `price_data`, subscription metadata `orderId`, optional trial | Values come only from module hooks reading the database |
| New provider events: `invoice.paid` (renewals only: `billing_reason = subscription_cycle`) and `customer.subscription.created/updated/deleted` | Same signed endpoint `/api/webhooks/payments`; core idempotency per event id applies to them too |
| A subscription checkout completed with nothing to pay (trial) counts as paid **only in subscription mode**; core then checks the amount against what the module expects (0 only when the order is a plan order and a trial is configured) | One-time checkouts with "no payment required" are still ignored (tested) |
| Provider methods `setCancelAtPeriodEnd`, `cancelNow`, `cardUpdateUrl`; `isAllowedBillingRedirect` (https `billing.stripe.com` only) | Test provider implements them as no-ops / "not available" |
| Hooks: `checkoutRecurring`, `expectedFirstPaymentMinor`, `onSubscriptionEvent`, `onOrderCopied`; `onOrderPaid` gets `started` / `renewalOf`; `RetryLaterError` (webhook answers 500 so the provider retries) | `physical-goods` implements `onOrderCopied` (renewal ships to the original address) |
| `orderNumber()` moved from the checkout engine to `lib/orders.ts` (shared with renewals) | No behaviour change |

## 3. Generated example and variance diff

| | Physical (01) | Perishable + subscription (04) | Digital + subscription (10) |
|---|---|---|---|
| Active modules | core, physical-goods | core, physical-goods, subscriptions | core, digital-goods, subscriptions |
| Data models | 18 | 20 (+ Plan, Subscription) | 19 |
| Checkout | with shipping steps | **identical steps** to 01 (plan rules are enforced, not a step) | no shipping steps |
| New slots | — | planInfo, cart.subscriptionNote, account.subscriptions, admin.subscriptions | same + digital slots |
| API routes | 12 | 15 (+ cancel, resume, payment-method) | 15 |
| Files / security test files | 160 / 13 | 177 / 16 | 168 / 15 |

End-to-end on the running perishable-subscription store (HTTP): plan ×2 refused (400) → plan ×1
+ a mug: the cart warns, and placing the order is refused (400) → mug removed → address + Standard
shipping → order → test payment → account shows "$20.00 every month · Active · renews 2027-01-08"
(15.00 plan + 5.00 shipping) → cancel → "ends 2027-01-08" → resume → card page: 409 (not
available with the test provider) → another customer's cancel: **404** → no provider ids in the
page.

## 4. Security report

| Check | Result |
|---|---|
| Subscription stores | **04: 154/154 · 10: 164/164 · 11: 126/126** (34 subscription tests incl. 2 red-team) |
| Regression | 01: 120/120 · 02: 130/130 · 06 (physical + digital + subscription): 192/192 |
| Repo tests | **420/420** (incl. subscription variance test; semantic tests now use an explicit stub fixture) |
| Type-check (stores, strict) | Clean |
| Production build + bundle secret scan | Built; 0 problems |
| Semgrep custom rules (repo modules, store 04) | 0 findings |
| gitleaks (repo; store 04 staged) | No leaks |
| pnpm audit (store 04) | No known vulnerabilities |
| ESLint (repo) | 0 errors, 41 warnings (unchanged). It caught a non-literal dynamic `import()` in my own test (rule SR-B-01); fixed with static imports |
| actionlint | Clean |
| Public Semgrep packs, CodeQL, Trivy, Grype, TruffleHog, Docker build, ZAP, Nuclei | Not run here (semgrep.dev blocked from this workspace); run in CI |
| Live Stripe (test mode) | **Not run**: no Stripe account/keys in this workspace. Stripe behaviour is covered by signed-payload mapping tests built from the SDK's own types; a real test-mode run is on the Phase 5 checklist |

**Suppressed findings:** none. New accepted risks: `risk:subscription-trial-abuse`,
`risk:renewal-stock`, `risk:deletion-provider-call`.

### Abuse cases → tests
SUB-01 anonymous 401 / other customer 404 for cancel, resume and card page; owner flow reaches the
provider and is audited; ended subscription not resumable; strict body · SUB-02 renewal for a
foreign subscription ignored; lower amount / other currency rejected + audited, no order; a 0
first payment rejected without a configured trial · SUB-03 duplicate event id, same invoice in two
events, concurrent renewals → one order; older state cannot roll back newer; early event retried
(nothing recorded), foreign event not retried; replayed checkout → one subscription · SUB-04
recurring price/interval/trial from server data only (checked on the call to the provider); plain
orders not recurring; quantity 2, inactive plan, plan + other items, plan deactivated after adding
→ refused · SUB-05 deletion cancels at the provider first; provider failure → account kept ·
SUB-06 five hostile URLs (other host, look-alike host, http, credentials) → 502, billing.stripe.com
→ 200 · SUB-07 strict rate limit · export contains subscriptions without provider ids · Stripe
mapping with signed payloads (trial start, one-time "no payment required" ignored, only
`subscription_cycle` invoices, deletion → canceled, tampered body refused).

### Red-team pass — two real bugs
| # | Finding | Fix |
|---|---|---|
| RT-25 | A new subscription started with "last event time = 0", so Stripe's `customer.subscription.created` (status `incomplete`, sent **before** payment) delivered late would knock a paid subscription back to `incomplete` — and the customer could then no longer cancel it. Test failed first | The subscription records the checkout event's time; older events are ignored, and a started subscription never goes back to `incomplete` |
| RT-26 | If a plan order was ever paid without a provider subscription (e.g. a product turned into a plan while an order was open), the payment hook threw, the webhook answered 500 forever and the **paid order stayed unpaid** | Keep the payment, start no subscription, write an audit entry for the owner (test added; found by code review, not by a failing run) |

## 5. Not built in this module
Upgrades/downgrades and proration, pausing, coupons, refunds of renewal orders from the store,
dunning e-mails from the store (Stripe's own), stock for renewal orders, tax, an owner UI for
creating plans (seed + database for now), a real Stripe test-mode run (Phase 5).

## 6. Assumptions
One plan per checkout; the recurring amount is the first order's total (plan + shipping);
renewal orders reuse the first order's lines and address; Stripe is the only provider with
recurring billing until `region-in` adds Razorpay (Phase 4).
