# India — operating notes (region-in)

This store prices in INR, shows Indian number formatting, takes online payments through
**Razorpay** hosted payment links, can offer **cash on delivery**, and issues **GST tax invoices**.
This page lists what you must set up, and what the store does not do for you. It is not tax advice:
confirm your GST treatment with your accountant.

## Razorpay (online payments)
1. In the Razorpay dashboard create API keys. Use **test** keys (`rzp_test_…`) while developing;
   production refuses to start with test keys.
2. Set in your secret manager: `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`,
   `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` (a new random value of 32+ characters).
3. Add a webhook in Razorpay → Settings → Webhooks:
   - URL: `https://<your-domain>/api/webhooks/payments`
   - Secret: the same `RAZORPAY_WEBHOOK_SECRET`
   - Events: `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`
4. Place a test order in test mode and check that it becomes "paid".

How it works: the customer is sent to a Razorpay payment link (`rzp.io`) for exactly the order
total; partial payments are disabled; links expire after about 30 minutes, like the order. An order
becomes paid only through the signed webhook — never from the browser's return to your site.
Razorpay does not sign a timestamp, so events older than 72 hours are refused; replays are ignored.
If a customer switches from an open payment link to cash on delivery, the link is cancelled first.

Not supported with Razorpay here: subscriptions (use Stripe), refunds from the admin (refund in the
Razorpay dashboard), saved cards.

**If money arrives for an order that was already cancelled** (rare: e.g. a link paid at the last
second), the order stays cancelled and a `payment.refund_needed` audit event is written. Refund
it in the Razorpay dashboard.

## Cash on delivery
Offered only when all of these hold: the setup answer enabled it; every item is a physical (or
perishable) product; the order is in INR and at most **₹50,000**; the customer's e-mail is
verified; and they have fewer than **3** unpaid COD orders.

COD orders are confirmed with stock reserved but **not paid**. In Admin → "Unpaid orders":
- ship as usual (status becomes "shipped, unpaid");
- when your courier remits the cash, **record the payment** with the exact order total and a
  reference (e.g. the courier's remittance id). Only admins with two-factor authentication can;
  every record is audited;
- if the parcel is refused or returned, **cancel** the order: its stock is released.

COD has real fraud and return-to-origin costs. The limits above are fixed in
`src/modules/region-in/hooks.ts` (`COD_MAX_MINOR`, `COD_MAX_OPEN`); change them there if needed.

## GST
- Prices you enter **include GST**. Each product has a GST rate (default **18%**) and an HSN code.
  The sample products use HSN `9999`, a placeholder: **set the real HSN code and rate for every
  product** (database or seed for now; no admin editor yet).
- Set `STORE_GSTIN` (your 15-character GSTIN; its check digit is validated at start-up). Without
  it, no tax invoices are issued.
- Place of supply: the buyer's GSTIN state if they gave one at checkout (business buyers), else
  the delivery address state, else your own state. Same state → CGST + SGST; otherwise IGST.
- Shipping is taxed at 18% (SAC 9965). If your shipping should follow the goods' rate (composite
  supply), adjust `SHIPPING_GST_BP` in `src/modules/region-in/invoice.ts`.
- Each paid order gets a tax invoice numbered `INV/<financial year>/000001` onwards, sequential
  and unique per financial year (April–March), dated when it is issued. Rates, HSN codes and
  place of supply are copied onto the order when it is placed, so later product changes do not
  alter old invoices. Customers see the invoice (printable page) on their order; it is included in
  their data export.
- Pay-later orders get their tax invoice when you record the payment.

Not done by this store: e-invoicing (IRN / QR code) — required above the turnover threshold, e-way
bills, credit notes for refunds, TDS/TCS, GST returns. Check which apply to you.
