# Subscriptions — operating notes

## How it works
- A plan is a product with a `Plan` row (interval: monthly, quarterly or yearly). Its price is the
  product's price. Plans in the same `group` are shown as alternatives on each other's page.
- Customers buy a plan through the normal cart and checkout, on its own, one at a time. Physical
  boxes go through the shipping steps; the shipping cost is billed every period too.
- Stripe bills every period. Each paid renewal creates a **paid order** in the store (same lines,
  same shipping address), which you fulfil like any order. Renewal orders do not reserve stock.
- Customers cancel (at the end of the paid period) or resume from their account page, and update
  their card on Stripe's hosted page. The store never sees card details.
- Deleting an account cancels its subscriptions at Stripe immediately. If Stripe cannot be reached,
  the deletion is refused so the customer is never left being charged.

## Stripe setup (required before going live)
1. Webhook endpoint `https://<your-domain>/api/webhooks/payments` must also receive:
   `invoice.paid`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted` (in addition to the checkout events in the pre-launch checklist).
2. Customer portal (Stripe Dashboard → Settings → Billing → Customer portal): enable
   **payment method updates**. The store opens the portal in its "update payment method" flow only.
3. Retries and failed-payment e-mails: configure them in Stripe (Billing → Revenue recovery). The
   store shows "Payment problem" while Stripe retries, and "Ended" when Stripe gives up.

## Free trials
If you set a trial, the first order is recorded at the plan price but charged 0; the first charge
happens when the trial ends (that renewal creates the first paid renewal order). Stripe collects a
card up front. **For physical boxes a trial means shipping a free box**: someone can sign up, receive
it and cancel. Use trials for memberships and digital plans, or ship only after the first renewal.

## Not built yet
Plan changes (upgrade/downgrade), pausing, coupons, refunds of renewal orders from the store
(refund in Stripe), tax.
