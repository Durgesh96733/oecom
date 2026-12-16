# Threat model — `dropshipping`

Written before the code (Phase 4c). This module requires `physical-goods`. It maps store products to
a supplier's SKUs and keeps stock, cost and shipping times in sync with the supplier's feed. The
sync runs on a schedule (`scripts/sync-supplier.ts`) or from the admin ("Sync now").

The supplier integration is a **generic adapter**: an HTTPS JSON feed at `SUPPLIER_API_BASE_URL`
with a bearer key. Real supplier APIs (AliExpress, Spocket, CJ…) differ. An adapter for them maps
their response into the same validated shape. Orders are **not** forwarded to the supplier
automatically: the admin sees the paid orders with supplier SKUs and places them.

## Assets

Supplier API key · supplier feed data (untrusted) · retail prices and margins · stock levels ·
the store server's network position (what it can reach).

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Store server | Supplier API | `GET {base}/products` with the API key | HTTPS only; host from configuration, never from data; DNS answers checked at connect time (no private, loopback, link-local or metadata addresses); no redirects; 15 s timeout; 5 MiB response cap; JSON only |
| Supplier API | Store server | Product feed | Untrusted. Each item is validated (strict schema, length caps, store currency only, integer money and stock, plain text only); invalid items are skipped and counted; at most 5,000 items |
| Store admin (role + 2FA) | `POST /api/admin/suppliers/sync`, draft activation | Nothing / product id and price | Admin route; rate limited; audited |

## Spoofing

The key is sent only to the configured host, in a header, and is never logged. A redirect is never
followed, so it is never sent anywhere else.

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Supplier feed changes the retail price customers pay (DRP-03) | The feed sets only **cost**, stock and shipping days. Retail price, name, description and the active flag belong to the owner. New SKUs become **inactive drafts** that the owner reviews and prices. If cost rises to the retail price or above, the product is deactivated and audited, so it is never sold at a loss | `dropshipping-price-sync` |
| Script or markup in supplier titles or descriptions (DRP-02) | Stored as plain text (tags and control characters removed, length capped), rendered by React (escaped); strict CSP | `dropshipping-feed-xss` |
| Malformed feed: negative or float stock, huge numbers, other currency, duplicate SKUs | Strict per-item schema; money capped at `MAX_MINOR`; first occurrence of a SKU wins; the whole run is recorded | `dropshipping-price-sync` |

## Repudiation

Every sync run is stored (counts, error). Cost changes, deactivations and draft activations are
audited.

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| SSRF: the supplier URL (or a DNS answer, or a redirect) points the server at internal services or cloud metadata (DRP-01) | Configured URL must be `https:` (validated at start-up). Every resolved address is checked when connecting: loopback, private, link-local, CGNAT, multicast, unspecified and metadata ranges are refused for IPv4 and IPv6, including IPv4-mapped IPv6. This also covers DNS rebinding. 3xx responses are errors | `dropshipping-ssrf` |
| Key or internal error details in admin pages or logs | Sync errors are stored as short generic messages | `dropshipping-ssrf` |

## Denial of service

Timeout, response size cap, item cap. "Sync now" is rate limited and does nothing while another
run started in the last 5 minutes is still marked running.

## Elevation of privilege

Only admins with 2FA trigger syncs or activate drafts.

## Out of scope (Phase 4c)

- Automatic order forwarding to suppliers.
- Supplier-specific adapters.
- Multiple suppliers.
- Webhooks from suppliers.
- Retail price rules (automatic margins).
