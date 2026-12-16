# Threat model — `perishable-goods`

Written before the code (Phase 4c, decision D9). This module requires `physical-goods`: perishable
items ship like physical ones (address and shipping steps). It adds three things:

- a **best-before date** per product;
- a **non-returnable** flag, shown to the customer;
- optional **delivery slots**: time windows with a fixed capacity that the customer picks at
  checkout.

## Assets

Delivery slot capacity (a shared, limited resource) · best-before dates (food safety and
customer trust) · the slot chosen for an order.

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Customer | `delivery-slot` checkout step | Slot id | Strict schema. The slot must be active, start at least 2 hours from now and at most 14 days ahead, have room, and not be later than the best-before date of any item in the cart |
| Customer | Cart | Perishable product | Refused when the product's best-before date is less than 1 day away |
| Store admin (role + 2FA) | `POST /api/admin/delivery-slots` | Start, end, capacity | Admin route; strict schema; end after start; at most 14 days ahead; capacity 1–500; audited |

## Spoofing

The customer sends only a slot id. Capacity, times and dates are read from the database.

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Booking a slot that is full, inactive, in the past, too soon, or after an item's best-before date (PER-01) | Checked in the step, and again inside the order transaction. A slot is taken with a conditional update (`booked < capacity`), so the last place cannot be taken twice; the loser's order rolls back | `perishable-goods-slots` (SQLite and PostgreSQL) |
| Changing the slot after ordering | The slot and its label are copied onto the order when it is placed | `perishable-goods-slots` |
| Selling expired food | The cart refuses items less than 1 day from their best-before date. At order time, every item must last until the chosen slot ends (or until tomorrow when no slot is chosen) | `perishable-goods-slots` |
| Admin creates a nonsense slot (negative capacity, end before start) | Strict schema | `perishable-goods-slots` |

## Repudiation

Slot creation is audited. The slot booked for an order is stored on the order.

## Information disclosure

The page shows a slot's remaining capacity ("3 left"), not who booked it.

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| Bots or a customer hold every slot without paying (PER-02) | Places are held only by orders. Unpaid orders expire after 30 minutes and give the place back. One customer can hold at most 2 unpaid orders with a slot at a time. Checkout routes are rate limited | `perishable-goods-slot-hoarding` |

## Elevation of privilege

Only admins with 2FA create slots.

## Out of scope (Phase 4c)

- Batch or lot tracking (several best-before dates for one product).
- Cold-chain monitoring.
- Per-postcode slot zones.
- Recurring slot templates beyond the 7-day sample in the seed.
