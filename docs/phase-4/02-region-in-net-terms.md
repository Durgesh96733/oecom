# Phase 4b — India region pack and net payment terms

Status: **complete, awaiting approval**. Date: 2026-12-08.
Decision D16 (approved 2026-12-08): one shared pay-later path in core, Razorpay through hosted
payment links, India prices include GST.

## 1. What was built

### Core: pay-later orders (shared by COD and invoice terms)
| Piece | What |
|---|---|
| States | `confirmed_unpaid` (accepted, stock reserved, no expiry) and `shipped_unpaid`. Allowed: pending → confirmed_unpaid; confirmed_unpaid → paid / shipped_unpaid / cancelled; shipped_unpaid → fulfilled / cancelled. Nothing unpaid can be "refunded"; nothing leaves cancelled/refunded |
| Checkout | The payment step lists the pay-later methods the active modules offer and the customer is eligible for; `POST /api/checkout {method}` (strict). Same pricing, approvals and stock reservation as online orders; the module's eligibility rule runs **inside** the order transaction |
| Admin | "Unpaid orders": record payment (admin + 2FA, exact total, once, with a reference; audited) or cancel (releases stock). Shipping a COD order moves it to "shipped, unpaid" |
| Hooks | `offlinePayment` (method, label, due days, `eligible()`), `paymentProvider` (a module can supply the provider, e.g. Razorpay) |
| Providers | New `closeCheckout()`: Stripe expires the session, Razorpay cancels the link, and either refuses if it cannot confirm the checkout is unpaid |

### region-in (now stable)
| Area | What |
|---|---|
| Defaults | INR and en-IN when region India is chosen; money formatted with the store locale |
| Razorpay | Hosted payment links (`rzp.io`) for the exact total, no partial payments, ~30 min expiry; fixed API host, manual redirects, 15 s timeout, response checked with a schema. Webhook: HMAC-SHA256 of the raw body, constant-time compare, event id required, events older than 72 h refused, then core's usual amount/currency/link/idempotency checks. Env: three keys required together, the region pack must be active, test keys refused in production |
| Cash on delivery | Only when chosen at setup; physical/perishable items only; INR; ≤ ₹50,000; verified e-mail; < 3 unpaid COD orders per customer |
| GST | Prices include GST; per-product rate (default 18%) and HSN code, **copied onto order lines** at checkout; optional GSTIN step for business buyers (check digit validated); place of supply from GSTIN, else delivery state, else seller state; CGST+SGST within the state, IGST otherwise; exact integer splitting; shipping at 18% (SAC 9965); invoice numbers `INV/2026-27/000001` per financial year, assigned atomically when paid, with a fixed issue date; printable, owner-only invoice page; included in data export |
| Docs | Store gets `docs/INDIA.md` (Razorpay webhook setup, COD handling, GST set-up and limits) |

### b2b-wholesale: net payment terms
Setup question `netTerms` (none / Net 15 / 30 / 60) is back. "Pay by invoice" is offered only to
members of **approved** companies, within a credit limit that **only the store admin** sets
(admin + 2FA, audited; default 0). Unpaid invoices count against the limit until paid. Approval
rules still apply. Company invoices show the amount due and the due date.

### Also
- **Store tests on PostgreSQL.** `TEST_DATABASE_URL=postgresql://…` runs the same tests on
  PostgreSQL; CI now runs every matrix store on SQLite and on PostgreSQL. This found two real problems (RT-30, RT-31).
- Sample prices are scaled to the store's currency (an INR store showed "₹22" earbuds).
- Test helper `completeAllSteps` runs every checkout step that applies in any composition.

## 2. Security report

| Check | Result |
|---|---|
| Repo tests | **439/439** |
| All 12 matrix stores, **SQLite** | 01: 136 · 02: 147 · 03: 108 · 04: 196 · 05: 208 · 06: 229 · 07–09: 136 each · 10: 227 · 11: 162 · 12: 182 — all passing, all type-checked |
| All 12 matrix stores, **PostgreSQL 16** (new) | Same counts, all passing |
| Mutation checks (protection removed → test must fail) | COD value cap, COD open-order cap, credit limit, approved-company check, webhook age limit, link host check (2 variants), invoice numbering, credit lock (fails on PostgreSQL 2 of 3 runs without it) — all detected |
| Seeding (01, 05, 10, 12), production build + bundle secret scan (05) | Clean |
| Live run (store 05) | Payment step lists COD → order `confirmed_unpaid`; online test payment → paid, invoice `INV/2026-27/000001`, IGST for a Karnataka delivery from a Maharashtra GSTIN; amounts add up (₹1,799 = ₹1,524.58 + ₹274.42) |
| ESLint | 0 errors; 42 warnings, all from before this phase (none in new code) |
| Semgrep custom rules, gitleaks, `pnpm audit` (store 05), actionlint | 0 findings (one Semgrep finding — Razorpay API response cast without validation — fixed with a schema, not suppressed) / no leaks / no known vulnerabilities / clean |
| Not run here | Public Semgrep packs, CodeQL, Trivy, Docker, ZAP, Nuclei, and the new CI PostgreSQL step itself (checked locally with the same commands) |

**Suppressed findings:** none.

### Abuse cases → tests
- IN-01: forged, tampered, wrong-secret, too-old or id-less webhooks refused; amount, currency or link mismatch refused; replay → duplicate.
- IN-02: COD refused for non-physical items, non-INR, over ₹50,000, or a 4th open COD order; switching from an open online checkout. Tested in `region-in-cod`.
- IN-04: GSTIN validation, tax split, intra- vs inter-state, financial-year edges, numbering under concurrency, stable number and date, owner-only invoice from snapshots. Tested in `region-in-gst`.
- IN-05: fixed API host, only `rzp.io` links, malformed ids, no recurring billing, closing links. Tested in `region-in-webhook`.
- B2B-05: net terms only for approved companies within credit; outstanding counts; parallel orders; only the store admin sets the limit; approval still required. Tested in `b2b-wholesale-net-terms`.
- CORE-21: unknown method refused; record payment needs admin with 2FA, the exact amount, and only once; online orders can't be paid by hand; pay-later orders never expire; cancel releases stock. Tested in `core-offline-payments`.

### Red-team findings this part (all fixed)
| Id | Finding | Fix |
|---|---|---|
| RT-29 | After switching to COD, the cancelled online order's payment link stayed payable for ~30 min: the customer could pay online **and** have a COD order. The late payment was rejected silently, so nobody would know to refund | Close the online checkout at the provider before switching; refuse if that can't be confirmed. Money for an unpayable order is now audited as `payment.refund_needed` |
| RT-30 | Two buyers of one company ordering "pay by invoice" at the same moment could both pass the credit check. Invisible on SQLite, which runs one write at a time; reproduced on PostgreSQL | Lock the company row before reading the outstanding total. The same pattern is applied to the COD open-order count |
| RT-31 | (From Phase 2.) `MAX_MINOR` was 10 billion, but a PostgreSQL `integer` holds 2.1 billion. On PostgreSQL, such amounts caused database errors instead of a clean refusal | `MAX_MINOR` = 2,147,483,647, plus a test that the limit fits; documented as `risk:money-limit` |
| — | The GST invoice date used the order's last-update time, so it changed when the order shipped | New `gstInvoiceDate`, set once with the number |
| — | Test bug: the invoice-numbering test assumed result order (passed on SQLite only) | Fixed. It now also checks that the numbers have no gaps |

## 3. Assumptions
- Razorpay Payment Links API and webhook format as documented: event `created_at` is inside the signed body, and link ids look like `plink_…`. Not tested against a live Razorpay account, so no real keys were used. The first real test-mode order is the owner's checklist item.
- GST rules are kept simple and stated in `docs/INDIA.md`. This is not tax advice. The owner sets rates and HSN codes.
- COD limits (₹50,000, 3 open orders) are sensible defaults, set in code.

## 4. Accepted risks (new)
- `risk:pay-later-manual`: an admin records offline payments by hand.
- `risk:cod-fraud`
- `risk:razorpay-webhook-window`: no signed timestamp, so a 72 h window.
- `risk:gst-scope`: no e-invoicing, e-way bills or credit notes; shipping taxed at 18%; placeholder HSN in the sample data.
- `risk:net-terms-collections`: no automatic dunning.
- `risk:money-limit`

Removed: `risk:b2b-net-terms` (now built).

## 5. Not built
- Refunds from the admin (use the provider's dashboard).
- Razorpay subscriptions (subscriptions need Stripe).
- e-invoicing (IRN/QR), e-way bills, credit notes, TDS/TCS.
- Phone/OTP checks and pincode blocklists for COD.
- Courier integration (Shiprocket).
- Overdue-invoice reminders.
- Admin editors for GST rates, HSN codes and credit beyond the single credit form.
- PDF invoices (the invoice is a printable page).
- `BigInt` money columns.
