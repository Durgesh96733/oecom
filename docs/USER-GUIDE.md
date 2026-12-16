# User guide

## 1. Create a store

```bash
npm create @oecom/store@latest my-store                 # interactive questions
npm create @oecom/store@latest my-store -- --yes        # all defaults
npm create @oecom/store@latest -- --config store.config.json   # from a saved answer file (no questions)
```

(`pnpm create @oecom/store` and `npx @oecom/create-store` work too.) The packages are published
with npm provenance, so `npm audit signatures` can check that the package was built by this
repository's release workflow. From a clone of this repository, use `node packages/cli/dist/index.js`
after `pnpm install && pnpm build`.

The questions, in order:

| Question | Choices | What it changes |
|---|---|---|
| What do you sell? | physical, digital, services, perishable (several allowed) | Modules for shipping, downloads, bookings, fresh goods |
| How do you sell? | one-time, subscription, B2B wholesale, dropshipping, marketplace\*, print-on-demand\* | Subscriptions, wholesale tiers and quotes, supplier sync |
| Who buys? | consumers, businesses, both | Reviews, guest checkout and promo codes; company accounts, approvals and invoices |
| Niche | fashion, electronics, pet care, courses, generic (+ beauty, grocery, art as generic) | Product attributes, filters, sample products, a recommended template |
| Region | global, India | INR, GST invoices, Razorpay, cash on delivery |
| Template | Atelier, Forge, Market, or your own (local folder or pinned GitHub commit) | Look and page layouts only; templates contain no code |
| Follow-ups | Depend on the modules | e.g. guest checkout, booking length, delivery windows, net terms, trial days |

\* `marketplace` and `print-on-demand` are planned and generate no code yet. The tool warns you
when you pick them.

Some combinations are refused or come with a warning, with the reason shown, for example:
- dropshipping with only digital products;
- marketplace together with B2B wholesale.

All rules are listed in `docs/phase-0/README.md`.

The answers are saved as `store.config.json` in the new store. Keep it: it records what the store
was built from, and `--config` rebuilds the same store. The file is checked on every run (schema,
unknown fields refused, template hash re-checked).

## 2. Run the store

```bash
cd my-store
pnpm install     # install scripts disabled (.npmrc)
pnpm setup       # Prisma client, local SQLite database, sample data
pnpm dev         # http://localhost:3000
```

Sign up, then open the confirmation link printed in the terminal (development e-mail goes to the
console). To make yourself admin, run `pnpm tsx scripts/make-admin.ts you@example.com`, sign in
again, and turn on two-factor authentication in your account. The admin area requires it.

## 3. What is in the store

The generated store's `README.md` and `docs/` folder describe exactly what was built. Typical
module guides:

| Guide | What it covers |
|---|---|
| `docs/CUSTOMERS.md` | Guest checkout, promo codes, reviews |
| `docs/FRESH.md` | Perishable goods and delivery windows |
| `docs/BOOKINGS.md` | Bookable services |
| `docs/DIGITAL-GOODS.md` | Downloads and license keys |
| `docs/SUBSCRIPTIONS.md` | Subscriptions |
| `docs/B2B.md` | Companies, wholesale and net terms |
| `docs/INDIA.md` | Razorpay, cash on delivery, GST |
| `docs/DROPSHIPPING.md` | Supplier sync |

## 4. Scheduled jobs

| Script | When | Present in |
|---|---|---|
| `scripts/expire-orders.ts` | Every 5 minutes | Every store |
| `scripts/purge-guests.ts` | Daily | Stores with guest checkout |
| `scripts/sync-supplier.ts` | Every N hours (your answer) | Dropshipping stores |

## 5. Before going live

Work through `docs/PRE-LAUNCH-CHECKLIST.md` in the store:
- production secrets and payment keys;
- PostgreSQL;
- admin with 2FA;
- webhooks;
- scheduled jobs;
- removing the sample data;
- legal pages.

The store refuses to start with test keys or weak secrets in production.

## 6. Tests

`pnpm test` in the store runs its security tests: price tampering, authorization, webhooks, races,
rate limits and more, for every module in the store. To run the same tests on PostgreSQL
(recommended; CI does this), use a new, empty database:

```bash
pnpm exec prisma generate --schema prisma/schema.postgres.prisma
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/empty_db pnpm test
pnpm exec prisma generate
```
