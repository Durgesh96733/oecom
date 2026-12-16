# Threat model — `b2c-experience`

Written before the code (Phase 4c, decision D17). Adds consumer features:

- product **reviews** by verified buyers, with moderation;
- a **wishlist**;
- **guest checkout** for physical-only carts;
- **promo codes**.

Guest checkout and discounts need two core changes, which are part of this module's scope:

- Guests are real but **temporary** accounts: Better Auth's anonymous user plus a session. Every
  existing ownership check therefore applies unchanged.
- Discounts are computed only by the server, inside the order transaction, and split across order
  lines before tax.

## Assets

Promo codes (money) · coupon usage counters · review text and ratings (shown to every visitor) ·
wishlists (personal) · guest orders, contact e-mails and delivery addresses · the signed guest
order link.

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Visitor with a physical-only cart | `POST /api/checkout/guest` | contact e-mail | Guest checkout enabled; cart has only physical/perishable items; not signed in; strict schema; rate limit (strict). Creates the anonymous user and session on the server, so the public Better Auth endpoint is blocked |
| Guest session | Store routes | Any | Only public routes (cart, checkout) and routes that opt in. Every other route (account export/delete, reviews, wishlist, company, …) answers 403 to guests |
| Anyone holding the cart | `POST/DELETE /api/coupons/apply` | Code | Strict pattern and length; checked against the current cart; rate limit (strict) plus a failure budget per IP and per cart |
| Verified customer | `POST /api/reviews` | Product id, rating, title, text | Verified e-mail, not a guest; must have a paid or fulfilled order containing the product; one review per product; plain text only, length caps, control characters removed |
| Customer | `POST /api/wishlist`, `DELETE /api/wishlist/[id]` | Product id / item id | The item must be the caller's own (otherwise 404) |
| Store admin (role + 2FA) | Coupon creation, review moderation | Code rules / status | Admin route; audited |
| Link holder | `/order-status/[id]?t=…` | Signed token | HMAC-SHA256 (key derived from `AUTH_SECRET`), 30-day expiry, constant-time compare; shows status, items and totals only (no address, no e-mail) |

## Spoofing

| Threat | Mitigation | Test |
|---|---|---|
| Brute-forcing coupon codes (B2C-02) | Route rate limit plus 5 failed attempts per minute per IP and per cart (429 afterwards, even for a valid code). Codes the store generates are 12 characters from a 32-character alphabet (60 bits) | `b2c-experience-coupon-bruteforce` |
| Forging a guest order link | HMAC over order id and expiry with a derived key; wrong, expired or truncated tokens → 404 | `b2c-experience-guest` |
| Creating guest accounts in bulk through Better Auth's own endpoint | `/api/auth/sign-in/anonymous` and `/api/auth/delete-anonymous-user` answer 404; guests are created only by the module route (rate limited, cart required) | `b2c-experience-guest` |
| A guest "upgrades" into someone else's account, or someone else's orders move into theirs | No automatic linking: when somebody signs in on the same browser, the guest's orders stay with the guest account. A cart still owned by a guest is handed to the new user with its checkout data (address) wiped | `b2c-experience-guest` |

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Single-use coupon redeemed twice by concurrent checkouts (B2C-01) | Conditional update `uses < maxUses` when the order is created, inside the order transaction (fails → whole order rolls back). One redemption row per order. "Once per customer" is enforced by a unique constraint | `b2c-experience-coupon-race` (SQLite and PostgreSQL) |
| Discount amount, percentage or total from the client | The code is the only input. Amount is computed by the server from the stored coupon and the server-priced cart, capped at the subtotal, and re-computed inside the order transaction | `b2c-experience-coupon-race` |
| Discount makes a line negative, or totals drift by rounding | Largest-remainder split across lines; every share is between 0 and its line total; shares add up to the discount exactly; payment provider line items still add up to the stored total | `b2c-experience-coupon-race` |
| Coupon kept after the order expires or is cancelled ("burnt" single-use code) or reused after it | Released on expiry/cancel (`onOrderReleased`); not released once paid | `b2c-experience-coupon-race` |
| Coupon on subscriptions (renewals would be charged at full price unannounced) | Coupons are refused for carts with recurring items | `b2c-experience-coupon-race` |
| Stored XSS in reviews (B2C-03) | Plain text only, rendered by React (escaped); no HTML/Markdown; control and bidi characters removed; strict CSP (nonce scripts only) as second line | `b2c-experience-review-xss` |
| Fake reviews | Verified buyers only, one per product, pre-moderation by default | `b2c-experience-review-xss` |

## Repudiation

Coupon creation and review moderation are audited (`module.b2c-experience.*`). Each coupon
redemption is a row linking coupon, order and user.

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| Reading or deleting another customer's wishlist (B2C-04) | Loaded by `id` **and** `userId` from the session; 404 otherwise; the wishlist is shown only on the owner's account page | `b2c-experience-wishlist-idor` |
| Reviewer identity exposed | Only the first name and initial are shown | `b2c-experience-review-xss` |
| Guest order link leaks personal data | No address, no e-mail, no payment data on that page; `Referrer-Policy` already strict-origin; `noindex` | `b2c-experience-guest` |
| Guest contact e-mail used to send mail to strangers | The store sends no e-mail to guest addresses. Placeholder account e-mails use the reserved `.invalid` domain, and `sendMail` refuses them | `b2c-experience-guest` |

## Denial of service

Guest creation, coupon checks and reviews are rate limited. A script (`scripts/purge-guests.ts`)
deletes guest accounts without orders after 7 days. Review lists are paginated (20 per page).

## Elevation of privilege

Guests are `customer` accounts with `emailVerified = false` and a `guest` flag. Core denies them every
non-public route unless the route opts in. Anything that requires a verified e-mail (cash on
delivery, reviews, companies, data export) stays closed to them. Coupon and review moderation
need admin + 2FA.

## Out of scope (Phase 4c)

- E-mails to guests (core sends no order e-mails to anyone yet).
- Linking a guest order to an account later.
- Review photos.
- Automatic coupons and stacking of several codes.
- Gift cards.
