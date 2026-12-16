# Threat model — `b2b-wholesale`

Written before the code (Phase 3d). Requires `b2b-experience`. Adds, for members of **approved**
companies only: tiered wholesale prices with a minimum order quantity (MOQ), larger line
quantities, approval of buyers' orders above a company limit, and quotes (request from a completed
checkout → store admin offers prices → company approver accepts → hosted payment).

## Assets

Wholesale price tiers (commercially sensitive) · negotiated quote prices · the approval rule
(company spending control) · order totals that reach the payment provider.

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Company buyer | cart / pricing (core) | product id, quantity | tier and MOQ applied on the server from the database, only if the cart's buyer is in an approved company |
| Company buyer | `POST /api/approvals` | (cart token) | snapshot of the priced cart, bound to cart id + version + total |
| Approver | `POST /api/approvals/[id]/approve` · `/reject` | id | same company; role approver/admin; never the requester |
| Company member | `POST /api/quotes` | (cart token) | completed checkout steps; snapshot of lines and step data |
| Store admin | `POST /api/admin/quotes/[id]/offer` | unit prices, shipping, validity | admin + 2FA; integer money; bounds; only `requested` quotes |
| Approver | `POST /api/quotes/[id]/accept` · `/decline` | id | same company; role approver/admin; offer unexpired; order built from the stored offer only |

## Spoofing

| Threat | Mitigation | Test |
|---|---|---|
| Non-member or member of a pending company gets wholesale prices | Tiers apply only when the cart's buyer is a member of an approved company, read at pricing time | `b2b-wholesale-tenant` |

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Order under the MOQ / tier minimum at the wholesale price (B2B-03) | The tier price applies only when the line quantity ≥ max(product MOQ, tier minimum); below that, the retail price | `b2b-wholesale-moq` |
| Client sends a price or a quote total | Requests carry ids and quantities only; quote orders are built from the stored offer; totals recomputed with integer money | `b2b-wholesale-quote-tamper` |
| Buyer changes the cart after approval (B2B-02) | Approval is bound to cart id + version + total; any change invalidates it | `b2b-wholesale-approval` |
| Quote accepted twice, after expiry, or after decline; offer changed after acceptance | State machine requested → offered → accepted/declined/expired; compare-and-set updates; offer only on `requested` | `b2b-wholesale-quote-tamper` |
| Overflow with large wholesale quantities | Core integer-money bounds on every line and total; line quantity cap 10,000 | `b2b-wholesale-moq` |

## Repudiation

| Threat | Mitigation | Test |
|---|---|---|
| "I never approved / accepted that" | Approval decisions, quote offers, acceptances and declines are audited with actor and amounts | `b2b-wholesale-approval` |

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| Company A sees company B's quotes, approvals or negotiated prices (B2B-01) | Every quote/approval query is scoped by the caller's company; ids from other companies → 404 | `b2b-wholesale-tenant` |
| Retail customers see tier prices | Tier table rendered only for members of approved companies | `b2b-wholesale-tenant` |

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| Quote / approval request floods | `strict` rate limit; at most 20 open quotes and 20 pending approvals per company | `b2b-wholesale-quote-tamper` |

## Elevation of privilege

| Threat | Mitigation | Test |
|---|---|---|
| Buyer approves their own order or a colleague's (B2B-04) | Approver/admin role required; the requester can never approve their own request | `b2b-wholesale-approval` |
| Buyer above the limit pays without approval | Checked inside order creation (core `beforePlaceOrder` hook) for the exact cart version and total | `b2b-wholesale-approval` |
| Buyer accepts a quote | Accept/decline require approver/admin | `b2b-wholesale-quote-tamper` |

## Net payment terms (Phase 4b, D16)

Pay-later "invoice" method through core's shared path.

| Threat | Mitigation | Test |
|---|---|---|
| A customer (or a pending/suspended company) buys on credit | Only members of approved companies; terms set by the owner's answer | `b2b-wholesale-net-terms` |
| Company exceeds its credit | Credit limit set **only by the store admin** (admin + 2FA); outstanding unpaid invoices + this order must fit; checked inside the order transaction | `b2b-wholesale-net-terms` |
| Two buyers of one company order at the same moment and both use the same credit (RT-30) | The company row is locked (written) before the outstanding total is read, so the second check waits and sees the first order. Without the lock the test fails on PostgreSQL (2 of 3 runs); with it, it passes | `b2b-wholesale-net-terms` (PostgreSQL in CI) |
| Company admin raises its own credit limit | Not a company setting; company routes refuse the field | `b2b-wholesale-net-terms` |
| Buyer bypasses the approval rule by paying later | Approval (`beforePlaceOrder`) runs for every method, including invoice terms | `b2b-wholesale-net-terms` |

## Out of scope (Phase 3d)

Customer-specific
price lists, quote negotiation rounds/messages, partial acceptance, tax.
