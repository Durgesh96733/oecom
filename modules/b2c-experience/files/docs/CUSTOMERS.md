# Consumer features — operating notes (b2c-experience)

## Guest checkout
- Offered only for carts with physical or perishable items, and only if you enabled it at setup.
  Digital items, services and subscriptions always need an account.
- A guest gets a temporary account for the checkout (8-hour session). Their contact e-mail is shown
  in Admin → "Guest orders". **The store does not e-mail guests.** Contact them yourself if needed.
- After paying, the guest sees a signed link to their order status (valid 30 days, no address shown).
- Guest orders are never merged into another account, even one with the same e-mail.
- Schedule `pnpm tsx scripts/purge-guests.ts` daily. It deletes unused guest accounts after 7 days.

## Promo codes
- Admin → "Promo codes": percent or fixed amount, optional minimum spend, end date, usage limit
  and "once per customer". Leave the code empty to get a random 12-character code. Use random
  codes for single-use vouchers: short codes like SPRING10 are meant to be public.
- One code per cart. The discount is split across the items before tax, and invoices show the
  discounted values.
- A code is used up when the order is placed. If an unpaid order expires or is cancelled, the use is
  given back. Codes cannot be used with subscriptions.
- **Delete the sample code WELCOME10 before launch.**

## Reviews
- Only customers with a paid order for the product can review it, once each.
- With "approve before publishing" (the default), new reviews wait in Admin → "Reviews". You can
  hide a published review at any time.
- Reviews are plain text. Only the reviewer's first name and initial are shown.

## Wishlist
- Signed-in customers save products. The wishlist appears on their account page and is private.
