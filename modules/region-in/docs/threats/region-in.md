# Threat model — `region-in`

Written before the code (Phase 4b, decision D16). India pack: Razorpay hosted Payment Links (UPI,
cards, netbanking on Razorpay's page), cash on delivery through core's shared pay-later path,
GST-inclusive prices with GST tax invoices (CGST + SGST within the seller's state, IGST across
states), the buyer's GSTIN at checkout for business buyers, and INR formatting.

## Assets

Razorpay key secret and webhook secret · order payment state · COD orders (stock is reserved
without payment) · GST invoice data (seller and buyer GSTIN, place of supply, sequential invoice
numbers) · buyer addresses and phone numbers (already held by physical-goods).

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Store server | Razorpay API (`api.razorpay.com`, fixed host, HTTPS, timeout) | payment link (amount, currency, order id) | amounts only from the stored order; no user-controlled URL is ever fetched |
| Browser | Razorpay hosted page (`rzp.io` / `razorpay.com`) | redirect | only Razorpay's own hosts are accepted as payment redirects |
| Razorpay | `POST /api/webhooks/payments` (core) | `payment_link.*` events | HMAC-SHA256 over the raw body with the webhook secret (constant-time), event id idempotency (core), order/link/amount/currency match (core), 72-hour age limit |
| Customer | checkout `cod` method | (order) | verified e-mail; only physical/perishable carts in INR; no subscriptions; value cap; open-COD-order cap |
| Company buyer | `gst-details` step | GSTIN | strict GSTIN format + check digit; state taken from the GSTIN |

## Spoofing

| Threat | Mitigation | Test |
|---|---|---|
| Forged Razorpay webhook marks an order paid (IN-01) | HMAC-SHA256 with the webhook secret over the exact raw body, constant-time compare; missing/invalid signature → 400 | `region-in-webhook` |
| Payment link of another order, or an unexpected host, presented to the browser | The link id is stored with the order and must match the event; only Razorpay hosts are allowed as redirects | `region-in-webhook` |

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Event with a different amount or currency (partial payment, tampered link) | `accept_partial: false`; core compares amount, currency and link id with the stored order | `region-in-webhook` |
| Replayed old webhook (Razorpay signs no timestamp) | Core event-id idempotency makes any replay a no-op; events older than 72 hours (signed `created_at`) are refused | `region-in-webhook` |
| GST computed from client data | Prices, rates (per product, snapshotted on the order line) and place of supply are server-side; the GSTIN only selects the state, and must be valid | `region-in-gst` |
| Invoice numbers reused or skipped by races | Per-financial-year counter incremented atomically in the payment transaction; unique per order; consecutive (checked on SQLite and PostgreSQL) | `region-in-gst` |
| Invoice date changes later (shipping, refunds update the order) | Own `gstInvoiceDate`, set once with the number | `region-in-gst` |
| Parallel COD requests all pass the "3 open orders" count | The customer's row is locked (written) before counting, inside the order transaction | `region-in-cod` (logic); race proved on PostgreSQL for the same pattern in `b2b-wholesale-net-terms` |

## Repudiation

| Threat | Mitigation | Test |
|---|---|---|
| "I never ordered this COD parcel" / disputed cash collection | COD orders require a verified account; placing, shipping, payment recording and cancellation are audited with actor | `region-in-cod` |

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| Another customer's GST invoice | Invoice page loads the order and applies the owner policy (404 otherwise) | `region-in-gst` |
| Razorpay secrets in logs, errors or the client bundle | Server-only module; log redaction; bundle secret scan; env validation names but never echoes values | `region-in-webhook`, core |

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| COD orders used to lock up stock (no payment needed) | At most 3 open COD orders per customer; value cap (₹50,000); verified e-mail; owner can cancel (stock released) | `region-in-cod` |
| Webhook floods | Core: rate limit, 256 KiB body cap, signature before any database work | core |

## Elevation of privilege

| Threat | Mitigation | Test |
|---|---|---|
| Customer marks their own COD order paid | Only admins (role + 2FA) record payments, and only for the exact order total | `region-in-cod`, core |
| COD for digital goods or subscriptions (delivered before payment) | COD only when every cart item is physical/perishable; core refuses pay-later for recurring checkouts | `region-in-cod` |

## Out of scope (Phase 4b)

Refunds through Razorpay, Razorpay subscriptions (subscriptions need Stripe), e-invoicing (IRN/QR)
and e-way bills, TDS/TCS, shipping-carrier integration (Shiprocket), PDF invoices (printable HTML).
Field-level encryption: this pack stores no secret personal data (a GSTIN is a public business
identifier), so the planned `FIELD_ENCRYPTION_KEY` was dropped rather than encrypting for show.
