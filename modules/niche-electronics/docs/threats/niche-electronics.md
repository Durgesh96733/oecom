# Threat model — `niche-electronics`

Written before the code (Phase 4a). A niche pack is **data only**: it declares product attributes
(brand, connectivity, warranty, power, condition) and seeds sample values. All logic is in core (`src/lib/attributes.ts`,
`AttributeTable`, `CatalogFilters`), shared by every niche pack and tested in `core-attributes`.

## Assets
Product attribute data · the catalog query.

## Trust boundaries
| From | To | Data | Validation |
|---|---|---|---|
| Shopper browser | `/products?…` | filter parameters | only declared filterable keys (own-property check) with a declared value; at most 5 |
| Store admin / seed | product pages | attribute values | rendered as React text; undeclared keys hidden; enum/number values validated on display |

## Spoofing
Not applicable: the pack adds no identities, sessions or routes.

## Tampering
| Threat | Mitigation | Test |
|---|---|---|
| Filter parameters with SQL/operator injection, undeclared or prototype keys (NCH-02) | Declared keys and values only; Prisma relation filter, no raw SQL | `niche-electronics-attributes`, `core-attributes` |
| A declared value that breaks out of a URL, query or HTML context | Manifest schema restricts values (`[A-Za-z0-9][A-Za-z0-9 .+/-]{0,29}`), labels and units | `niche-electronics-attributes` |

## Repudiation
Not applicable: the pack performs no user actions.

## Information disclosure
| Threat | Mitigation | Test |
|---|---|---|
| Filters reveal inactive products or undeclared attribute data | The catalog query always requires `active: true`; only declared keys are displayed | `core-attributes` |

## Denial of service
| Threat | Mitigation | Test |
|---|---|---|
| Filter flooding (many or long parameters) | At most 5 filters; each value must be one of ≤ 40 declared values (≤ 30 chars); indexed `(key, value)` | `core-attributes` |

## Elevation of privilege
| Threat | Mitigation | Test |
|---|---|---|
| Stored attribute value with markup/script runs in shoppers' browsers (NCH-01) | React text rendering only (no raw HTML), nonce CSP as a second layer | `niche-electronics-attributes`, `core-attributes` |

## Out of scope (Phase 4a)
Admin editing of attributes (database/seed for now), range filters on numbers, faceted counts.
