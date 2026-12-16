# Business buyers — operating notes

## Companies
- A customer creates a company from their account; they become its **admin**. The company is
  **pending** until you approve it in Admin → "Companies to approve". Check the company (name,
  tax ID, contact e-mail) before approving: approval unlocks business prices.
- Roles: **admin** (members, settings, approval limit), **approver** (approves buyers' orders,
  accepts quotes), **buyer** (orders; above the limit needs approval).
- Admins invite colleagues by e-mail. The link works once, for 7 days, and only for an account
  with the invited e-mail address. Membership is checked on every request, so removing someone
  takes effect immediately.
- To suspend a company, set its `status` to `suspended` in the database (no admin button yet).

## Orders, invoices and PO numbers
- Company buyers can enter a PO number at checkout. All members see the company's orders and
  printable invoices in their account, and can "order again".

## Wholesale (b2b-wholesale)
- Price tiers (`PriceTier`: product, minimum quantity, unit price) and a minimum order quantity
  per product (`Product.wholesaleMoq`, default from setup) apply only to members of **approved**
  companies, and only to products without options. Below the MOQ the regular price applies.
- Buyers' orders above the company's approval limit need an approver's approval for that exact
  cart and checkout details; any change asks again.
- Quotes: a company member requests one from a completed checkout. You price it in Admin →
  "Quote requests" (unit prices, shipping, validity). An approver accepts it and pays online.
- Net payment terms (if chosen at setup: Net 15/30/60): approved companies can choose "Pay by
  invoice" at checkout **within the credit limit you set** in Admin → "Company credit" (default 0:
  no credit until you set one). Unpaid invoices count against the limit until you record their
  payment in Admin → "Unpaid orders". The order is confirmed and can be shipped before payment;
  its due date is shown on the company's invoice. Buyers above the approval limit still need an
  approver. Late payments are not chased automatically — check the due dates.
- Not built yet: customer-specific price lists, an admin editor for tiers (seed data and the
  database for now), automatic reminders for overdue invoices.
