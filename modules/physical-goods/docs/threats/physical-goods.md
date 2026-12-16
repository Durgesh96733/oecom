# Threat model — `physical-goods`

Written before the code (Phase 3). Adds: product variants with their own price and stock,
customer addresses, shipping zones and methods, two checkout steps (address, method), shipping
cost in the order total, shipments with tracking, and an admin "mark as shipped" action.

## Assets

Variant stock levels · shipping prices and free-shipping thresholds · customer addresses (PII) ·
order shipping snapshots · shipment/tracking data · the admin fulfilment action.

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Browser | `/api/cart` | product id, variant id, quantity | strict zod; variant must be active and belong to the product; products with variants require one |
| Browser | checkout steps `shipping-address`, `shipping-method` | address fields or a saved address id; a shipping method id | strict zod with length caps and an ISO country allowlist; saved address must belong to the actor; method must be active and serve the address country |
| Browser | `/api/account/addresses[/id]` | address CRUD | customer only; object-level ownership on every read/write |
| Admin browser | `/api/admin/orders/[id]/ship` | carrier, tracking number | admin role + 2FA; order state machine; audit |
| Store server | Database | variant stock decrement | conditional update inside the order transaction |

## Spoofing

| Threat | Mitigation | Test |
|---|---|---|
| Customer marks their own order as shipped | Fulfilment route requires `admin` access (role + 2FA) | `physical-goods-fulfilment` |

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Client sends a shipping price, a cheaper method from another zone, or `shippingMinor` | Step input is only an id; the server checks the method serves the address country and reads the price from the DB at pricing time and again in the order transaction | `physical-goods-shipping` |
| Client picks a variant of a different (cheaper) product, or an inactive variant | Variant must belong to the product and be active; unit price comes from the variant row | `physical-goods-variants` |
| Client omits the variant to get the base price of a product that has variants | Products with variants reject lines without a variant | `physical-goods-variants` |
| Free-shipping threshold gamed by changing the cart after choosing a method | Any cart change resets checkout progress (core); threshold evaluated on the server-side subtotal at order time | `physical-goods-shipping` |
| Address step skipped to avoid a zone check | Engine enforces order; method step re-validates against the stored address | `physical-goods-shipping` |
| Overselling a variant under concurrency | Conditional decrement `stock >= qty` on the variant inside the order transaction | `physical-goods-variants` |

## Repudiation

| Threat | Mitigation | Test |
|---|---|---|
| Admin denies shipping an order | Shipment row + order state change + audit entry in one transaction | `physical-goods-fulfilment` |

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| IDOR on saved addresses (read, edit, delete, or use in checkout) | Policy rule `address:*` requires ownership; all queries scoped by owner; foreign ids answer 404 | `physical-goods-addresses` |
| Address PII over-collection | Only name, two address lines, city, region, postal code, country; phone optional | `physical-goods-addresses` |
| Address data rendering as markup | React text nodes only | `physical-goods-addresses` |
| Order shipping snapshot exposed to other users | Shown only through the core order pages, which enforce `order:read` | core `core-authz` |

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| Unlimited saved addresses | Cap of 20 per account; address routes rate-limited (`standard`/`strict`) | `physical-goods-addresses` |
| Reserving all stock with unpaid orders | Core order expiry releases variant stock too | `physical-goods-variants` |

## Elevation of privilege

| Threat | Mitigation | Test |
|---|---|---|
| Customer or admin-without-2FA reaches fulfilment | `admin` access level in the route wrapper (role + 2FA) | `physical-goods-fulfilment` |
| Shipping an unpaid order | State machine allows `paid -> fulfilled` only | `physical-goods-fulfilment` |

## Out of scope (Phase 3)

Carrier rate APIs and label printing (no outbound calls: shipping prices are owner-defined), address
verification services, multi-warehouse stock, returns/RMA.
