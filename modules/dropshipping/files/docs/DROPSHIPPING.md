# Dropshipping — operating notes

## Connecting a supplier
- Set `SUPPLIER_API_BASE_URL` (https) and `SUPPLIER_API_KEY`. The sync reads
  `GET {base}/products` with `Authorization: Bearer <key>`. It expects a JSON list (or
  `{ "products": [...] }`) of items like this:
  `{ "sku", "title", "description", "costMinor", "currency", "stock", "shipMinDays", "shipMaxDays" }`.
  Most supplier APIs need a small adapter that maps their format to this one.
- For your safety, the sync will not connect to private or internal addresses (SSRF protection),
  follows no redirects, and refuses answers over 5 MB or 5,000 items.
- Schedule `pnpm tsx scripts/sync-supplier.ts` every few hours (your setup answer), or press
  "Sync now" in Admin → "Supplier".

## What the sync changes
- **Cost, stock and shipping days only.** It never changes your prices, names, descriptions or
  which products are live.
- New SKUs arrive as **drafts** (not for sale). Set the price and publish them in Admin →
  "Supplier". The suggested price is cost + 50%.
- If the supplier's cost reaches your price, the product is **paused** and an audit event is
  written. Raise the price, then publish it again.

## Orders
- Orders are **not** sent to the supplier automatically. Admin → "Supplier" lists paid orders with
  supplier SKUs. Place them with your supplier and ship to the address in "Shipments".
