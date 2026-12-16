# Phase 0 — Architecture & Security Proposal

Status: **APPROVED 2026-12-07** — all decisions D1–D9 accepted as recommended.
These decisions are binding for later phases; changing one needs a new approval and an
entry in the Decision log below.

Working name: `create-oecom-store` (published as scoped `@oecom/create-store`, run with
`npm create @oecom/store`). Rename is a find-and-replace; see Decision D1.

---

## 1. Decisions (all approved 2026-12-07)

| # | Decision | Approved choice | Why it matters |
|---|---|---|---|
| D1 | Product name and npm scope | Reserve an npm org now (e.g. `@oecom`) | Scoped name is the main typosquat / dependency-confusion defense. The unscoped `create-*-store` name should also be reserved as a pointer package. |
| D2 | **Auth library** | **Better Auth instead of Auth.js** | Auth.js was handed to the Better Auth team in Sept 2025; it now gets security patches only and new projects are steered to Better Auth. Auth.js's Credentials provider also forces JWT sessions, which conflicts with "rotate sessions / revoke on privilege change". Better Auth gives DB sessions, built-in rate limiting, 2FA and an organization plugin (fits B2B company accounts). Password hash swapped to Argon2id via `@node-rs/argon2` (prebuilt binaries, no install scripts). |
| D3 | Can axes be multi-select? | `productTypes` multi (1–4), `businessModels` multi (1–3), `customerType` single | Real stores mix physical + digital, or one-time + subscription. Single-select would force a rewrite later. Cost: more combinations to test (handled by the conflict table + matrix). |
| D4 | What may a **custom** (third-party) template contain? | v0.1: design tokens, layout-variant choices from a fixed list, CSS, raster images and fonts. **No TSX/JS, no SVG.** First-party templates may ship TSX. | "Templates are data" protects the generator, but TSX in a template still runs inside the generated store. Restricting custom templates to non-executable content removes that whole supply-chain path. SVG is excluded because it can carry script. |
| D5 | Templating engine | Mustache-style, logic-less, interpreter-based (no compile-to-function). Module code is copied as plain `.ts/.tsx` files, not templated. | Handlebars, EJS and Eta compile templates with `new Function`, which the spec bans. Keeping module code as real files means it is type-checked and scanned in the repo, not only after generation. |
| D6 | Prisma fragments | New models as `.prisma.fragment`; fields added to other modules' models via structured `extends` entries in module.json; merged schema checked with `prisma validate` | Prisma has no partial models, so "merge fragments" needs a defined extension mechanism. |
| D7 | Install with `--ignore-scripts` vs. Prisma | Install with scripts off, then the CLI runs `prisma generate` as a separate, visible `execFile` step | Prisma's client needs a generate step that normally runs from postinstall. This keeps scripts off without breaking the 5-minute target. |
| D8 | DAST cadence | ZAP baseline + Nuclei on every PR for all matrix profiles; ZAP **active** scan nightly and on release tags | Active scans of 12+ running stores per PR would take well over an hour. Release cannot ship unless the latest nightly active scan is clean. |
| D9 | v0.1 scope for `perishable` | Add a small `perishable-goods` module (requires physical-goods): expiry/best-before, delivery-slot step, no-returns flag | The spec lists `perishable` as a product type but no module for it. |

### Decision log

| Date | Decision | Status | Applies from |
|---|---|---|---|
| 2026-12-07 | D1 working name `create-oecom-store`, scope `@oecom` (reserve npm org before first publish) | Approved | Phase 1 |
| 2026-12-07 | D2 Better Auth (DB sessions) + `@node-rs/argon2` instead of Auth.js | Approved | Phase 2 |
| 2026-12-07 | D3 productTypes multi (1–4), businessModels multi (1–3), customerType single | Approved | Phase 1 |
| 2026-12-07 | D4 custom templates: tokens, layout variants, CSS, raster images, WOFF2 only — no JS/TSX/SVG | Approved | Phase 1 |
| 2026-12-07 | D5 logic-less, interpreter-based renderer; module code copied as real files | Approved | Phase 1 |
| 2026-12-07 | D6 `.prisma.fragment` for new models + `extends` entries; `prisma validate` after merge | Approved | Phase 2 |
| 2026-12-07 | D7 install with `--ignore-scripts`, then explicit `prisma generate` step | Approved | Phase 2 |
| 2026-12-07 | D8 ZAP baseline + Nuclei per PR; ZAP active nightly + release gate | Approved | Phase 1 skeleton, Phase 5 full |
| 2026-12-07 | D9 add `perishable-goods` module | Approved | Phase 4 |
| 2026-12-07 | D10 Node.js minimum 22.12 instead of 20 (Node 20 is end-of-life; vitest 5 needs 22.12) | Approved 2026-12-07 | Phase 1 |
| 2026-12-07 | D11 TypeScript 6.0.3 (typescript-eslint does not support TS 7 yet) | Approved 2026-12-07 | Phase 1 |
| 2026-12-07 | D12 Route paths ban `..` only as a segment, so Better Auth's `[...all]` route is allowed (follows from D2) | Approved 2026-12-07 | Phase 1 |
| 2026-12-07 | D13 Own fail-closed in-memory tar reader instead of node-tar (archives are never extracted to disk) | Approved 2026-12-07 | Phase 1 |
| 2026-12-08 | D14 Module extension hooks (`contributes.hooks` → `StoreHooks`: pricing, stock, adjustments, cart facts, policies, export/delete), optional slot groups, generated settings and seed runner | Approved 2026-12-08 | Phase 3 |
| 2026-12-08 | D15 Subscriptions: plans are products bought through the normal cart/checkout (alone, quantity 1); the payment provider gains a recurring mode and subscription events (renewal paid, subscription updated) routed to module hooks; each paid renewal creates a paid order; customers cancel/resume in the store (at period end) and update their card on the provider's hosted page; one payment webhook endpoint | Approved 2026-12-08 | Phase 3 |
| 2026-12-08 | D16 Pay-later orders: one shared core path for cash on delivery (region-in) and net payment terms (b2b-wholesale) — new states `confirmed_unpaid` and `shipped_unpaid`; orders may ship before payment and become paid only when an admin records a payment equal to the order total; abuse limits per method. Razorpay via hosted Payment Links (redirect, no third-party script). India prices include GST; GST invoices break out CGST/SGST or IGST | Approved 2026-12-08 | Phase 4b |
| 2026-12-09 | D17 Guest checkout and discounts. Guests (physical-only carts, when the owner allows it) get a temporary Better Auth anonymous account and session, so every ownership check is unchanged; guests are refused by every non-public route unless the route opts in; guest orders are never merged into another account (no automatic linking — a shared computer must not move one person's orders into another's account); after the session ends a guest sees the order only through an HMAC-signed, expiring link. Discounts (promo codes): one discount per cart, computed on the server inside the order transaction, split across order lines before tax (each line stores its share), single-use limits enforced by a conditional update when the order is created and given back when an unpaid order is released | Approved 2026-12-09 | Phase 4c |
| 2026-12-09 | D18 v0.1 scope (made by Claude at the owner's instruction "take the decisions yourself"): `marketplace` and `print-on-demand` stay manifest-only stubs for v0.1, as the spec allows; their stores generate with a warning. Shared store time zone (`STORE_TIME_ZONE`, default by country) for time windows. Services v0.1: one service per order, quantity 1. Dropshipping: generic HTTPS JSON adapter, manual order placement | Decided 2026-12-09 | Phase 4c |
| 2026-12-09 | D19 Distribution (decided by Claude): two npm packages, `@oecom/core` and `@oecom/create-store` (bin `create-store`, so `npm create @oecom/store` works), published only from the tag-triggered release workflow with npm provenance, after the release gate and a packed-tarball smoke test. The CLI package carries the module catalogue and templates as data | Decided 2026-12-09 | Phase 5 |

---

## 2. Folder structure

```
oecom/
├─ packages/
│  ├─ cli/                     # @oecom/create-store — thin: prompts, args, output
│  │  ├─ src/{index.ts, prompts.ts, args.ts, install.ts}
│  │  └─ test/
│  └─ core/                    # pure logic, no I/O except through injected fs
│     ├─ src/
│     │  ├─ resolve/           # resolveProfile(), conflict table, follow-ups
│     │  ├─ manifest/          # schema + semantic validation of module.json
│     │  ├─ config/            # safe parse + validate store.config.json
│     │  ├─ compose/           # layered merge, prisma merge, checkout pipeline, slots
│     │  ├─ render/            # logic-less renderer (no eval / Function / dynamic import)
│     │  ├─ fs-safe/           # path jail, symlink/zip-slip guards, write-plan
│     │  ├─ template-source/   # builtin | local path | GitHub@SHA fetch, limits, hashing
│     │  └─ exec/              # execFile wrapper with argv arrays + allowlisted binaries
│     └─ test/{unit, property, security}/
├─ base-app/  → moved: the base app IS the `core` module (modules/core/files/), Phase 2
│  ├─ app/(store)/  app/(account)/  app/(admin)/   # admin is its own route group
│  ├─ lib/{policy/, money/, checkout-engine/, rate-limit/, env/, audit/, http/}
│  ├─ prisma/base.prisma
│  └─ tests/security/
├─ modules/
│  ├─ physical-goods/  digital-goods/  services-booking/  subscriptions/
│  ├─ b2b-wholesale/  dropshipping/  marketplace/  print-on-demand/
│  ├─ perishable-goods/  b2c-experience/  b2b-experience/
│  ├─ niche-fashion/  niche-electronics/  niche-courses/  niche-pet-care/  (more later)
│  ├─ region-in/
│  └─ <each>/
│     ├─ module.json
│     ├─ schema/*.prisma.fragment
│     ├─ components/  server/  routes/  seed/
│     ├─ docs/threats/<id>.md            # STRIDE, written before code
│     └─ tests/{unit, security}/
├─ templates/
│  ├─ atelier/  forge/  market/          # 3 first-party templates
│  └─ <each>/template.json, tokens.json, preview.webp
├─ schemas/                    # published JSON Schemas (module, store-config, template)
├─ security/
│  ├─ semgrep/                 # custom rules (raw SQL, client price, eval, ...)
│  ├─ eslint-rules/
│  ├─ fixtures/malicious-templates/   # zip-slip, symlink, hooks, oversized, ...
│  ├─ fixtures/malicious-configs/     # __proto__, deep nesting, huge strings, ...
│  └─ payloads/xss-corpus.txt
├─ matrix/profiles/*.store.config.json   # the CI test matrix (≥12)
├─ docs/
│  ├─ phase-0/  architecture/  authoring/{modules,templates,questions,region-packs}.md
│  └─ security/{threat-model.md, requirements.md, architecture.md, accepted-risks.md}
├─ .github/{workflows/, ISSUE_TEMPLATE/, pull_request_template.md, dependabot.yml}
├─ SECURITY.md  CONTRIBUTING.md  CHANGELOG.md  LICENSE  README.md
└─ pnpm-workspace.yaml  pnpm-lock.yaml  .npmrc (ignore-scripts=true)
```

Rule: `packages/core` has no network and no shell. Only `template-source/` (network) and
`exec/` (shell) touch the outside, and each is a single small file under extra review.

---

## 3. Manifests

### 3.1 module.json — `schemas/module.schema.json`

Key points of the schema (full file is the source of truth):

- `security` block is **required**, with ≥1 asset, ≥1 trust boundary, ≥1 control,
  ≥1 abuse case and ≥1 security test. A module without it fails validation.
- `requiredControls` and each abuse case's `mitigatedBy` come from a **closed catalogue**
  of control IDs (docs/security/requirements.md §3). A typo is a validation error, not a
  silently missing control.
- Every route must declare `access` (deny-by-default). `webhook` routes must be
  `signed-webhook` and vice versa. Any route with POST/PUT/PATCH/DELETE must declare a
  `rateLimit` class.
- An env var marked `secret` cannot be named `NEXT_PUBLIC_*` (Next.js would ship it to the browser).
- All file paths are relative and reject `..`, absolute paths, backslashes and drive letters.
- `activatesWhen` / `askWhen` are declarative conditions (axis matches + anyOf/allOf/not),
  never expressions or code.

### 3.2 Semantic checks (code, run after the schema)

JSON Schema can't express cross-file rules, so `manifest/semantic.ts` also fails CI when:

1. The threat-model file is missing or lacks all six STRIDE headings.
2. Any abuse case's `test` file doesn't exist, or a declared security test file has zero tests.
3. A `webhook` route exists but `webhook-signature-verify`, `webhook-replay-window` and
   `webhook-idempotency` aren't all in `requiredControls`.
4. A route has a `[id]`-style param but no `resource` (object-level authz would be skipped).
5. Any `requires` / `conflictsWith` names an unknown module, or requires form a cycle.
6. Two modules contribute the same checkout `order` or the same layout slot.
7. Condition nesting depth > 3.
8. A `stub` module has no entry in `docs/security/accepted-risks.md`.

### 3.3 store.config.json — `schemas/store-config.schema.json`

- `answers` (the 4 axes + region + follow-ups), `resolved` (modules + security profile +
  warnings), `template` (builtin / path / GitHub pinned to a 40-char commit SHA + sha256
  integrity), optional `overrides`.
- **`resolved` is derived and verified**: on regenerate the CLI re-runs `resolveProfile`
  and refuses to continue if the result differs. A hand-edited module list can't sneak in.
- **`overrides` can only change presentation** (tokens, layout variants). There is no key
  that disables a module or a security control — the spec's "insecure options must not
  exist as a configuration choice".
- Follow-up keys reject `__proto__`, `constructor`, `prototype`; values are bounded
  primitives. Parsing happens with a 64 KiB size cap and depth cap of 8 before the schema runs.
- `displayName` and niche `label` are display-only and are never used in paths, shell or
  config keys; `project.name` (strict slug) is the only user string used in a path.

---

## 4. Resolution rules

### 4.1 Activation

| Module | Activates when | Requires |
|---|---|---|
| `core` | always | — |
| `physical-goods` | productTypes ∋ physical or perishable, **or** businessModels ∋ dropshipping or print-on-demand | — |
| `perishable-goods` | productTypes ∋ perishable | physical-goods |
| `digital-goods` | productTypes ∋ digital | — |
| `services-booking` | productTypes ∋ services | — |
| `subscriptions` | businessModels ∋ subscription | — |
| `b2b-wholesale` | businessModels ∋ b2b-wholesale | b2b-experience |
| `dropshipping` | businessModels ∋ dropshipping | physical-goods |
| `marketplace` (stub) | businessModels ∋ marketplace | — |
| `print-on-demand` (stub) | businessModels ∋ print-on-demand | physical-goods |
| `b2c-experience` | customerType ∈ {b2c, both} | — |
| `b2b-experience` | customerType ∈ {b2b, both}, or b2b-wholesale active | — |
| `niche-<preset>` | niche.preset = preset (free text → `generic` unless user picks a preset) | — |
| `region-in` | region = in | — |

Activation runs to a fixpoint (a module activated by `requires` can activate others) and is
deterministic: modules are sorted by id before every step, so the same answers always give
the same output.

### 4.2 Conflicts and rejections (never silent)

Priority when rules collide: **security > legal/region > product type > business model >
customer type > niche > template > user overrides.** Nothing lower can switch off something higher.

| Combination | Result | Explanation shown to user |
|---|---|---|
| productTypes = only digital and/or services + dropshipping or print-on-demand | **Reject** | Those models ship physical goods. Add `physical` or pick another model. |
| b2b-wholesale + customerType = b2c | **Reject** | Wholesale needs company buyers. Choose `b2b` or `both`. |
| marketplace + b2b-wholesale | **Reject (v0.1)** | Two tenant dimensions (vendor × company) need their own isolation design; planned after v0.1. |
| marketplace + dropshipping | **Reject (v0.1)** | Vendor-owned and supplier-owned fulfilment conflict; planned after v0.1. |
| Guest checkout (b2c) + digital / subscription / b2b items | **Auto-resolve + warning** `W-GUEST-CHECKOUT-DISABLED-*` | Downloads, subscriptions and invoices must be bound to an account (security wins). Guest checkout stays on only for carts with physical items only. |
| region-in COD + digital, services or subscription items | **Auto-resolve + warning** | COD is offered only for physical-only carts. |
| perishable + dropshipping | **Allow + warning** | Supplier cold-chain is not verified by the store. |
| subscription + services | **Allow + warning** | Recurring membership works; booking credits per period are out of scope for v0.1. |
| customerType = b2b + b2c-only niche presets (none in v0.1) | n/a | Table kept extensible. |

Unknown or over-long answers never reach resolution — they fail zod validation first.

### 4.3 Checkout pipeline (ordered; duplicate `order` values fail the build)

| Order | Step | From module | Shown when |
|---|---|---|---|
| 0 | cart-review | core | always |
| 10 | account (sign-in / create; guest only if allowed) | core | always |
| 15 | ~~plan-select~~ — dropped by D15: a plan is chosen as a product; rules enforced in the order transaction | subscriptions | — |
| 20 | booking-slot | services-booking | cart has service |
| 25 | company-po (PO number, approver) | b2b-experience | buyer is company |
| 30 | shipping-address | physical-goods | cart has physical |
| 35 | delivery-slot | perishable-goods | cart has perishable |
| 40 | shipping-method | physical-goods | cart has physical |
| 50 | ~~request-quote~~ — built as an action on a completed checkout (`checkout.*` slot + `/api/quotes`), not a step (Phase 3d) | b2b-wholesale | — |
| 58 | review (accept terms) — moved before payment in Phase 2 | core | always |
| 60 | payment (hosted: Stripe Checkout / Razorpay Standard; net terms — Phase 4 — will skip the redirect) | core + region | always |
| 90 | confirmation | core | always |

Tax, discounts, shipping cost and totals are not steps: the server recomputes them from the
database at every step and again inside the payment-creation transaction.

### 4.4 Variance this produces (DoD example pair)

| | digital + one-time + B2C + courses | physical + wholesale + B2B + electronics (+ India) |
|---|---|---|
| Modules | core, digital-goods, b2c-experience, niche-courses | core, physical-goods, b2b-wholesale, b2b-experience, niche-electronics, region-in |
| Data models | DigitalAsset, DownloadGrant, LicenseKey, Review, Wishlist | Variant, Inventory, Address, Shipment, Company, CompanyMember, PriceTier, Quote, Invoice (GST) |
| Checkout | cart → account → payment → review → confirm | cart → account → company-PO → address → shipping → quote **or** payment/net-terms → review → confirm |
| Layouts | lesson curriculum on product page, "My library" in account | spec table + tier price grid on product page, reorder and invoices in account |

---

## 5. Assumptions

- Hosting target for generated stores is a Node server (Docker or a Node host). Edge
  runtimes are not targeted in v0.1 (Argon2id and Prisma don't run there).
- Rate limiting uses the database in dev and Redis/Upstash in production behind one interface.
- Email in generated stores goes through a provider interface with a console provider in dev.
- One store = one currency in v0.1.

## 6. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Combination explosion across 4 multi-select axes | Untested profiles ship bugs | Conflict table + matrix of ≥12 profiles chosen to cover every module and every pairwise module interaction at least once (pairwise coverage computed in CI), plus property tests on resolveProfile |
| CI time (12+ stores × build + SAST + DAST) | Slow PRs | Parallel matrix jobs, cache pnpm store, active DAST nightly (D8) |
| Scanner noise | Pressure to suppress | Every suppression needs an entry in accepted-risks.md; CI fails on suppressions without one |
| Better Auth / Next.js major upgrades | Breaking regenerations | Pin exact versions in generated apps; Renovate PRs run the full matrix |
| Third-party GitHub templates | Supply-chain attack | D4 limits + pinned SHA + hash + file preview + confirm |
| "Under 5 minutes" with all scanning | Users skip | Scanners run in *our* CI, not during `npx`; the CLI only runs fast local checks |

## 7. What Phase 0 does NOT include

No code beyond the schemas. No module threat models yet (written per module in Phase 3/4,
before its code). No template schema yet (Phase 1). No CI workflow files yet (Phase 1).

## 8. Verification done in this phase

`schemas/examples/validate.mjs` checks the schemas with Ajv (strict mode) against the
example files: 3 valid documents are accepted and 18 deliberately bad ones are rejected
(missing security block, typo in a control id, secret env named `NEXT_PUBLIC_*`, `../`,
absolute, drive-letter and backslash paths, unsigned webhook route, unrated POST route,
expression in a condition, `__proto__` key, shell characters in project name, override
trying to disable security, unpinned GitHub template, markup in niche label, empty axis).
It also checks that the 49 control IDs in docs/security/requirements.md exactly match the
schema enum. Strict mode caught three schema mistakes of mine during this, now fixed.

Run: `cd schemas/examples && npm i ajv@8 && node validate.mjs`
