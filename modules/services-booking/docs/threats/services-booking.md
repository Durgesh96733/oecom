# Threat model — `services-booking`

Written before the code (Phase 4c). Services (product kind `service`) are booked into time slots,
each with a fixed number of places (1 for one-to-one appointments). Slots belong to one service.
The admin creates them in runs: the owner's default length (`slotMinutes`) plus a buffer
(`bufferMinutes`) between them.

A booking is:
- **held** while its order is unpaid;
- **confirmed** when the order is paid;
- **cancelled** when the order is released or the customer cancels.

Customers can reschedule or cancel their own confirmed bookings, up to 24 hours before the start.

v0.1 rule: one service per cart, quantity 1. Several services means several orders. This keeps the
mapping from step to slot unambiguous.

## Assets

Slot places (a shared, limited resource) · customer bookings (who comes when) · the 24-hour
change window.

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Customer | `booking-slot` checkout step | Slot id | Strict schema. The slot must belong to the service in the cart, be active, start at least 2 hours ahead and at most 60 days ahead, and have a free place |
| Customer | `GET/PATCH/DELETE /api/bookings/[id]` | Booking id; new slot id | The booking must be the caller's own (otherwise 404). It must be confirmed and start more than 24 hours from now. The new slot must belong to the same service and pass the same checks |
| Store admin (role + 2FA) | `POST /api/admin/booking-slots` | Service, first start, count, places | Admin route; strict schema; product must be an active service; at most 50 slots per call, within 60 days; audited |

## Spoofing

Customers send only ids. Times, places and the service come from the database.

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Two customers book the last place of a slot at the same time (SVC-01) | A place is taken with a conditional update (`booked < capacity`) inside the order transaction. The loser's order rolls back. Rescheduling takes the new place the same way before giving the old one back | `services-booking-double-book` (SQLite and PostgreSQL) |
| Booking a slot of another service, or a past, closed or full one | Checked in the step and again when the order is placed | `services-booking-double-book` |
| Quantity 5 of a one-to-one service, or two services in one cart | Refused when the line is added, and again at order time | `services-booking-double-book` |

## Repudiation

Slot creation and every customer reschedule or cancel are audited. A cancel of a paid booking is
audited as `module.services-booking.refund_needed`, so the owner refunds it.

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| Reading, cancelling or rescheduling another customer's booking (SVC-02) | Loaded by id and checked against the session's user through the central policy; 404 otherwise | `services-booking-idor` |
| Seeing who booked a slot | Product pages show only free times | `services-booking-idor` |

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| Bots or one customer hold every slot without paying (SVC-03) | Places are held only by orders. Unpaid orders expire after 30 minutes and give the place back. One customer can hold at most 2 unpaid bookings. Checkout and booking routes are rate limited | `services-booking-hoarding` |

## Elevation of privilege

Only admins with 2FA create slots. Customers act only on their own bookings.

## Out of scope (Phase 4c)

- Staff or resource calendars.
- Calendar sync (ICS/Google).
- Automatic refunds on cancellation.
- Reminders.
- Per-period booking credits for memberships (warned at setup).
