# Modules

Generated from `modules/*/module.json` by `scripts/gen-module-docs.mjs`. Do not edit by hand.

| Module | Kind | Status | Active when | Requires | What it adds |
|---|---|---|---|---|---|
| `b2b-experience` | experience | stable | customerType: b2b, both | — | Company accounts for business buyers: store-approved companies, member roles (admin, approver, buyer), e-mail invitations, PO numbers at checkout, company order history, printable invoices and reorder. |
| `b2b-wholesale` | capability | stable | businessModels: b2b-wholesale | `b2b-experience` | Wholesale for approved company buyers: tiered prices with minimum order quantities, large quantities, approval of buyers' orders above a company limit, and quotes (request → store offer → company acceptance → hosted payment). |
| `b2c-experience` | experience | stable | customerType: b2c, both | — | Consumer features: product reviews by verified buyers (moderated), wishlists, guest checkout for physical-only carts (temporary accounts, D17), and promo codes split across order lines. |
| `core` | core | stable | always | — | Catalog, cart, orders, accounts, admin, hosted payments, central authorization and the checkout engine every store starts from. |
| `digital-goods` | capability | stable | productTypes: digital | — | Downloadable products: private file storage, signed user-bound expiring links, download limits, optional license keys and a customer library. |
| `dropshipping` | capability | stable | businessModels: dropshipping | `physical-goods` | Supplier mapping and a scheduled sync of stock, cost and shipping times from a supplier feed (generic HTTPS JSON adapter, SSRF-guarded). The feed never sets retail prices; new SKUs arrive as drafts; products are paused when cost reaches price. |
| `marketplace` | capability | stub | businessModels: marketplace | — | Multiple vendors with their own catalog, orders, commission and dashboard. Stub in v0.1. |
| `niche-courses` | niche-pack | stable | niche: courses | — | Online courses niche pack: product attributes shown on product pages and, where marked, used as catalog filters; sample data. |
| `niche-electronics` | niche-pack | stable | niche: electronics | — | Electronics niche pack: product attributes shown on product pages and, where marked, used as catalog filters; sample data. |
| `niche-fashion` | niche-pack | stable | niche: fashion | — | Fashion niche pack: product attributes shown on product pages and, where marked, used as catalog filters; sample data. |
| `niche-generic` | niche-pack | stable | niche: generic, beauty, grocery, art | — | Generic, beauty, grocery and art stores niche pack: product attributes shown on product pages and, where marked, used as catalog filters; sample data. |
| `niche-pet-care` | niche-pack | stable | niche: pet-care | — | Pet care niche pack: product attributes shown on product pages and, where marked, used as catalog filters; sample data. |
| `perishable-goods` | capability | stable | productTypes: perishable | `physical-goods` | Perishable items: best-before dates (nothing sold within a day of them), a no-returns notice, and optional delivery windows with fixed capacity, taken atomically when an order is placed. |
| `physical-goods` | capability | stable | anyOf: [object Object], [object Object] | — | Physical products: variants with their own price and stock, saved addresses, shipping zones and methods, shipments with tracking. |
| `print-on-demand` | capability | stub | businessModels: print-on-demand | `physical-goods` | Design options on products mapped to a print provider. Stub in v0.1. |
| `region-in` | region-pack | stable | region: in | — | India pack: Razorpay hosted Payment Links (UPI, cards, netbanking), cash on delivery (pay-later, D16), GST-inclusive prices with GST tax invoices (CGST/SGST or IGST), buyer GSTIN for business buyers, INR formatting. |
| `services-booking` | capability | stable | productTypes: services | — | Bookable services: time slots with a fixed number of places per service, booked atomically at checkout, held until paid; customers reschedule or cancel their own bookings up to 24 hours ahead. |
| `subscriptions` | capability | stable | businessModels: subscription | — | Recurring plans billed by the payment provider: plan products bought through the normal checkout, renewal orders, cancel/resume at period end, hosted card update. |

## Security per module

Every stable module has a threat model (`modules/<id>/docs/threats/`) written before its code, and
abuse cases mapped to security tests that run in every generated store that includes it.

| Module | Threat model | Abuse cases → tests |
|---|---|---|
| `b2b-experience` | `modules/b2b-experience/docs/threats/b2b-experience.md` | B2BX-01 → `b2b-experience-invoice-idor.test.ts`<br>B2BX-02 → `b2b-experience-role-escalation.test.ts`<br>B2BX-03 → `b2b-experience-stale-session.test.ts`<br>B2BX-04 → `b2b-experience-invites.test.ts`<br>B2BX-05 → `b2b-experience-company.test.ts` |
| `b2b-wholesale` | `modules/b2b-wholesale/docs/threats/b2b-wholesale.md` | B2B-01 → `b2b-wholesale-tenant.test.ts`<br>B2B-02 → `b2b-wholesale-quote-tamper.test.ts`<br>B2B-03 → `b2b-wholesale-moq.test.ts`<br>B2B-04 → `b2b-wholesale-approval.test.ts`<br>B2B-05 → `b2b-wholesale-net-terms.test.ts` |
| `b2c-experience` | `modules/b2c-experience/docs/threats/b2c-experience.md` | B2C-01 → `b2c-experience-coupon-race.test.ts`<br>B2C-02 → `b2c-experience-coupon-bruteforce.test.ts`<br>B2C-03 → `b2c-experience-review-xss.test.ts`<br>B2C-04 → `b2c-experience-wishlist-idor.test.ts`<br>B2C-05 → `b2c-experience-guest.test.ts` |
| `core` | `modules/core/docs/threats/core.md` | CORE-01 → `core-price-tampering.test.ts`<br>CORE-02 → `core-price-tampering.test.ts`<br>CORE-03 → `core-webhooks.test.ts`<br>CORE-04 → `core-authz.test.ts`<br>CORE-05 → `core-authz.test.ts`<br>CORE-06 → `core-auth.test.ts`<br>CORE-07 → `core-order-state.test.ts`<br>CORE-08 → `core-http.test.ts`<br>CORE-09 → `core-http.test.ts`<br>CORE-10 → `core-http.test.ts`<br>CORE-11 → `core-env.test.ts`<br>CORE-12 → `core-authz.test.ts`<br>CORE-13 → `core-checkout.test.ts`<br>CORE-14 → `core-checkout.test.ts`<br>CORE-15 → `core-http.test.ts`<br>CORE-16 → `core-http.test.ts` |
| `digital-goods` | `modules/digital-goods/docs/threats/digital-goods.md` | DIG-01 → `digital-goods-downloads.test.ts`<br>DIG-02 → `digital-goods-downloads.test.ts`<br>DIG-03 → `digital-goods-delivery.test.ts`<br>DIG-04 → `digital-goods-uploads.test.ts`<br>DIG-05 → `digital-goods-uploads.test.ts`<br>DIG-06 → `digital-goods-licenses.test.ts`<br>DIG-07 → `digital-goods-delivery.test.ts` |
| `dropshipping` | `modules/dropshipping/docs/threats/dropshipping.md` | DRP-01 → `dropshipping-ssrf.test.ts`<br>DRP-02 → `dropshipping-feed-xss.test.ts`<br>DRP-03 → `dropshipping-price-sync.test.ts` |
| `marketplace` | — (stub) | MKT-01 → `marketplace-tenant.test.ts`<br>MKT-02 → `marketplace-commission.test.ts`<br>MKT-03 → `marketplace-escalation.test.ts` |
| `niche-courses` | `modules/niche-courses/docs/threats/niche-courses.md` | NCH-01 → `niche-courses-attributes.test.ts`<br>NCH-02 → `niche-courses-attributes.test.ts` |
| `niche-electronics` | `modules/niche-electronics/docs/threats/niche-electronics.md` | NCH-01 → `niche-electronics-attributes.test.ts`<br>NCH-02 → `niche-electronics-attributes.test.ts` |
| `niche-fashion` | `modules/niche-fashion/docs/threats/niche-fashion.md` | NCH-01 → `niche-fashion-attributes.test.ts`<br>NCH-02 → `niche-fashion-attributes.test.ts` |
| `niche-generic` | `modules/niche-generic/docs/threats/niche-generic.md` | NCH-01 → `niche-generic-attributes.test.ts`<br>NCH-02 → `niche-generic-attributes.test.ts` |
| `niche-pet-care` | `modules/niche-pet-care/docs/threats/niche-pet-care.md` | NCH-01 → `niche-pet-care-attributes.test.ts`<br>NCH-02 → `niche-pet-care-attributes.test.ts` |
| `perishable-goods` | `modules/perishable-goods/docs/threats/perishable-goods.md` | PER-01 → `perishable-goods-slots.test.ts`<br>PER-02 → `perishable-goods-slot-hoarding.test.ts` |
| `physical-goods` | `modules/physical-goods/docs/threats/physical-goods.md` | PHY-01 → `physical-goods-variants.test.ts`<br>PHY-02 → `physical-goods-variants.test.ts`<br>PHY-03 → `physical-goods-shipping.test.ts`<br>PHY-04 → `physical-goods-addresses.test.ts`<br>PHY-05 → `physical-goods-addresses.test.ts`<br>PHY-06 → `physical-goods-fulfilment.test.ts` |
| `print-on-demand` | — (stub) | POD-01 → `print-on-demand-upload.test.ts`<br>POD-02 → `print-on-demand-pricing.test.ts` |
| `region-in` | `modules/region-in/docs/threats/region-in.md` | IN-01 → `region-in-webhook.test.ts`<br>IN-02 → `region-in-cod.test.ts`<br>IN-03 → `region-in-cod.test.ts`<br>IN-04 → `region-in-gst.test.ts`<br>IN-05 → `region-in-webhook.test.ts` |
| `services-booking` | `modules/services-booking/docs/threats/services-booking.md` | SVC-01 → `services-booking-double-book.test.ts`<br>SVC-02 → `services-booking-idor.test.ts`<br>SVC-03 → `services-booking-hoarding.test.ts` |
| `subscriptions` | `modules/subscriptions/docs/threats/subscriptions.md` | SUB-01 → `subscriptions-idor.test.ts`<br>SUB-02 → `subscriptions-webhook.test.ts`<br>SUB-03 → `subscriptions-webhook.test.ts`<br>SUB-04 → `subscriptions-pricing.test.ts`<br>SUB-05 → `subscriptions-idor.test.ts`<br>SUB-06 → `subscriptions-idor.test.ts`<br>SUB-07 → `subscriptions-idor.test.ts` |

## Setup questions added by modules

| Module | Question | Default |
|---|---|---|
| `b2b-experience` | Allow several users per company account? | true |
| `b2b-wholesale` | Default minimum order quantity? | 1 |
| `b2b-wholesale` | Require approval for company orders above a limit? | true |
| `b2b-wholesale` | Offer payment terms to approved companies (pay later by invoice)? | "none" |
| `b2c-experience` | Allow guest checkout for physical-only carts? | true |
| `b2c-experience` | Review moderation? | "pre" |
| `digital-goods` | How many times can a buyer download each file? | 5 |
| `digital-goods` | Issue license keys with purchases? | false |
| `dropshipping` | How often to sync supplier stock (hours)? | 24 |
| `perishable-goods` | Let customers choose a delivery time slot? | true |
| `physical-goods` | Track stock levels and block overselling? | true |
| `physical-goods` | Do you ship internationally? | false |
| `region-in` | Offer cash on delivery (physical-only carts)? | true |
| `region-in` | Is the business GST-registered? | true |
| `services-booking` | Default booking length? | "30" |
| `services-booking` | Buffer between bookings (minutes)? | 0 |
| `subscriptions` | Which billing intervals do you offer? | ["monthly"] |
| `subscriptions` | Free trial length in days (0 = none)? | 0 |
