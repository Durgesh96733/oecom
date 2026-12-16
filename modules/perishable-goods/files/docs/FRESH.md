# Perishable goods — operating notes

- Set each perishable product's **best-before date** (`Product.bestBefore`) and keep it up to date
  as you restock. Items less than a day from that date cannot be added to carts. An order is refused
  if an item would pass the date before the chosen delivery window ends.
- `Product.noReturns` shows "cannot be returned" on the product page. The sample perishable products
  have it set.
- **Delivery windows** (if enabled): add them in Admin → "Delivery windows" (up to 14 days ahead,
  with a number of places).
  - Customers pick one at checkout.
  - A place is held while the order is unpaid and given back if it expires (after 30 minutes).
  - One customer can hold at most 2 unpaid windows.
  - The window is shown on the order.
- Times are shown in the store's time zone. Set `STORE_TIME_ZONE` (for example `Asia/Kolkata`) if the
  default for your country is wrong.
