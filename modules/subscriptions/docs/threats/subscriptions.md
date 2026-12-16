# Threat model — `subscriptions`

Written before the code (Phase 3c, decision D15). Adds: plans (a product with a billing interval),
recurring checkout through the payment provider, a local mirror of each subscription's state,
renewal orders for every paid renewal invoice, cancel/resume at period end from the account
page, and a link to the provider's hosted page for updating the card.

## Assets

Subscription state (status, period end, cancel flag) · paid-period entitlements (renewal orders
feed shipping and downloads) · the provider's subscription and customer ids · the customer's
ability to stop being charged.

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Customer browser | cart / checkout (core) | product id, quantity | a plan product must be the only line, quantity 1; price from the database |
| Store server | payment provider | recurring checkout | interval, price and trial come from the database and the owner's settings, never from the request |
| Payment provider | `POST /api/webhooks/payments` (core) | checkout, invoice and subscription events | signature + 5-minute tolerance (core), event id idempotency (core), amount/currency/subscription match (module), event-time ordering |
| Customer browser | `POST /api/subscriptions/[id]/cancel` · `/resume` · `/payment-method` | subscription id | customer session, object-level policy (owner), strict body, `strict` rate limit, state checks |
| Store server | provider billing page | redirect URL | only `https://billing.stripe.com/` URLs are handed to the browser |

## Spoofing

| Threat | Mitigation | Test |
|---|---|---|
| Forged "renewal paid" event grants a paid period / renewal order | Core signature verification; a renewal must name a subscription this store created, with the stored amount and currency | `subscriptions-webhook` |
| Event for a subscription created outside the store (owner's dashboard, another app on the same account) | Ignored unless it maps to a local subscription; never creates one | `subscriptions-webhook` |

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Client sends a cheaper price, interval or trial (SUB-04) | Request carries only product id and quantity; recurring price = server-priced order; interval from the plan row; trial from settings | `subscriptions-pricing` |
| Several plans, a plan plus other items, or quantity > 1 in one checkout (bills one plan, ships many) | Refused when added (quantity) and again inside the order transaction (exactly one line, quantity 1) | `subscriptions-pricing` |
| Owner deactivates a plan after it was added to a cart | Re-checked when the order is created | `subscriptions-pricing` |
| Out-of-order provider events roll the state back (e.g. old "active" after "canceled") | Each subscription stores the time of the last applied provider event; older events are recorded and ignored | `subscriptions-webhook` |
| Renewal invoice with a different amount (price changed at the provider, partial payment) | Amount and currency must equal the stored recurring amount; otherwise rejected and audited, no order | `subscriptions-webhook` |
| A trial makes the first payment 0 | Accepted only when the order is a plan order and the owner configured a trial; otherwise a 0 payment is a mismatch | `subscriptions-webhook` |

## Repudiation

| Threat | Mitigation | Test |
|---|---|---|
| "I cancelled but was charged" / "I didn't cancel" | Cancel and resume are audited with actor and time; provider is the source of truth and is mirrored | `subscriptions-idor` |

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| Reading another customer's subscriptions | Account list is queried by session user; routes load by id then apply the owner policy (404 otherwise) | `subscriptions-idor` |
| Provider ids leak to the browser | Only status, plan name, period end and flags are rendered; the card page URL is created server-side per request | `subscriptions-idor` |

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| Hammering cancel/resume/card-page (each calls the provider) | `strict` rate limit; state checks before any provider call | `subscriptions-idor` |
| Event arriving before the subscription exists locally (race between checkout and subscription events) | Answer 500 so the provider retries later, only when the event names an order of this store that is still unpaid; never loops on foreign events | `subscriptions-webhook` |

## Elevation of privilege

| Threat | Mitigation | Test |
|---|---|---|
| Cancel/resume/card page on another customer's subscription by changing the id (SUB-01) | Object-level policy `subscription:<verb>` (owner only) | `subscriptions-idor` |
| Replayed or duplicated renewal extends the period twice / creates two orders (SUB-03) | Core event-id idempotency; renewal orders keyed by invoice id (unique) | `subscriptions-webhook` |
| Deleting the account but still being charged | Account deletion cancels active subscriptions at the provider first; if that fails, deletion fails and nothing is deleted | `subscriptions-idor` |
| Unsafe redirect via the card page | Only `https://billing.stripe.com/…` is returned | `subscriptions-idor` |

## Out of scope (Phase 3c)

Plan changes (upgrade/downgrade, proration), pausing, metered billing, coupons, dunning e-mails
from the store (the provider's own retry/e-mail settings apply), stock reservation for renewal
orders (subscription boxes are treated as made to order), tax.
