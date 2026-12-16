# Bookable services — operating notes

- Services are products of kind `service`. One service per order, quantity 1. For a group class,
  give its slots more than one place.
- Create slots in Admin → "Bookings": choose the service, the first start time and how many slots.
  Each slot uses your default length, with your buffer between slots. Slots can be up to 60 days
  ahead.
- Customers pick a time at checkout. The place is held while the order is unpaid (30 minutes),
  then confirmed when payment arrives. One customer can hold at most 2 unpaid bookings.
- Customers can move or cancel their own bookings up to 24 hours before the start, from their
  account page. **A cancelled paid booking is not refunded automatically.** It is recorded as a
  `module.services-booking.refund_needed` audit event: refund it in your payment provider's
  dashboard.
- Set `STORE_TIME_ZONE` if your country's default time zone is wrong.
