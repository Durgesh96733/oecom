# Phase 4a — templates and niche packs

Status: **complete and approved 2026-12-08**. Date: 2026-12-08.
Phase 4 is delivered in three parts, each stopping for review: **4a** templates + niche packs
(this report), **4b** India region pack + net payment terms, **4c** remaining modules.

## 1. Templates

Until now templates were validated at download time but **not applied**: every store looked the
same. Now:

| Piece | What |
|---|---|
| Application | Tokens → CSS variables in `src/styles/template.css` (`color.mutedText` → `--color-muted-text`, matching core); stylesheets, fonts and CSS images copied under `src/styles/template/` and bundled by Next.js (served from the store's own origin). `template.json`, the preview and README are not copied |
| Layering | core tokens → template → `store.config.json` overrides |
| Layout variants | `src/generated/layout.ts`; core pages implement all of them: home (hero-grid, editorial, catalog-first, minimal), catalog (grid, list, masonry), product page (gallery-left, gallery-top, spec-table, split), cart (page, drawer*), account (sidebar, tabs) |
| Built-ins | **Atelier** (editorial, serif, fashion/beauty/art), **Forge** (dense, list catalog, spec tables, sharp corners — electronics/B2B), **Market** (rounded, bright, masonry — grocery/pet care/courses/subscriptions). They live in `templates/` and are loaded through **exactly the same validation** as custom templates |
| Recommendation | `rankTemplates` scores each template's `supports` against the answers; the CLI pre-selects the best (interactive: a picker; `--yes`: the best). The 12 matrix profiles now cover all three |
| Regeneration | `--config` reloads the recorded template; path/GitHub templates must still match the recorded integrity hash, otherwise refused |

\*`drawer` renders as a side-panel cart page; a slide-over drawer needs client code and is not built.

**Visual check** (headless Chrome screenshots of four generated stores): Atelier — editorial home,
grid, attribute table; Forge — compact list catalog, spec-table product page; Market — rounded
masonry catalog, gallery-on-top product page. The screenshots caught one real usability problem:
Market's top gallery was a full-width square that pushed price and "Add to cart" below the fold;
it is now a 16:9 banner. The digital-courses screenshot confirmed the delivery-note fix (§3).

## 2. Niche packs (all five now stable)

Niche packs are **data**: each declares product attributes in its manifest (new, schema-checked
`contributes.attributes`: keys, labels, types, units, allowed values — values limited to
`[A-Za-z0-9][A-Za-z0-9 .+/-]{0,29}`). All logic is in core, written once and tested once:

| Pack | Attributes (★ = catalog filter) | Sample products |
|---|---|---|
| generic (also beauty, grocery, art) | brand, made in, collection★ | core's generic samples, tagged |
| fashion | size★, color★, fit★, for★, material | overshirt, sweater, dress, tee |
| electronics | brand, connectivity★, warranty (months), power, condition★ | earbuds, USB-C hub, smart plug, refurbished speaker |
| courses | level★, duration (hours), language★, format★, certificate | tags the digital samples |
| pet care | for★, life stage★, pet size★, pack size (kg) | dog food, kitten food, chews, bird seed |

Core: `ProductAttribute` model (unique per product+key, indexed key+value), `AttributeTable`
(product pages) and `CatalogFilters` (plain GET form, no JavaScript). The catalog reads only
**declared, filterable keys** (own-property check) with **declared values**, at most 5, as Prisma
relation filters (no raw SQL), always with `active: true`. Display shows only declared keys and
valid enum/number values, as React text.

Seeding is now two-pass: every seed runs in order (core, the niche pack's own samples, then
modules that add or enrich products: variants, tiers, plans, digital files), then every seed's
optional `afterAll` step runs (niche packs tag products that still have no attributes).
Fashion/electronics/pet-care seed their own fitting samples — the first screenshot showed a "Brass
Desk Lamp, Size S" in a fashion store; a later screenshot showed the courses store with **no**
attributes, because the pack tagged products before the digital module had created them. All 12
profiles were then regenerated and seeded: every product has attributes; the wholesale
electronics store has its tiers; profile 03 (services) has no sample products yet, because
`services-booking` is still a stub (4c).

## 3. Other changes

| Change | Why |
|---|---|
| **Fixed (Phase 3b bug):** the product page did not load `kind`, so the digital "instant download" note never appeared | Found reading the page while adding layouts |
| Template validator: `url()` targets now resolve **relative to the stylesheet** (as browsers/bundlers do) and must exist in the template | Before, a template could pass validation and then break the store build; the old test fixture had exactly that mistake |
| `niche-fashion` question `sizeSystem` removed | It had no effect (letter sizes only); no dead questions |
| Settings expose `NICHE`; layout types generated explicitly | Core seed choice; type-safe variant checks |

## 4. Security report

| Check | Result |
|---|---|
| Repo tests | **439/439** (template application, default look, niche variance, URL-resolution cases) |
| Stores per template | 01 Atelier **129/129** · 05 Forge **169/169** · 04 Market **163/163** (+6 core attribute tests, +3 niche tests each) |
| All 12 matrix stores | 01: 129 · 02: 140 · 03: 101 · 04: 163 · 05: 169 · 06: 222 · 07–09: 129 each · 10: 194 · 11: 155 · 12: 149 — all passing; all 12 also regenerated, type-checked and **seeded** after the final seed change |
| Type-check, production build | Clean (all three template stores built and served) |
| ESLint | 0 errors; one new "unsafe regex" warning in my own number check — rewritten without the nested quantifier |
| Semgrep custom rules, gitleaks | 0 findings / no leaks |
| Not run here | public Semgrep packs, CodeQL, Trivy, Docker, ZAP, Nuclei (CI) |

**Suppressed findings:** none. Threat model: GEN-13 (applied template CSS), GEN-14 (visual
spoofing by the owner's own template — accepted), GEN-15 (changed custom template on
regeneration). New accepted risks: `risk:template-visual`, `risk:niche-attributes-admin`.

### Abuse cases → tests
NCH-01 stored markup in attributes rendered as text; undeclared keys hidden; invalid enum/number
values hidden · NCH-02 unknown/prototype keys ignored; injection strings, case variants, empty,
long and array values dropped; ≤ 5 filters; AND-ed relation filters; filtering returns only
matching products · templates: CSS imports/remote/data/escape/expression/javascript/traversal,
missing or root-relative `url()` targets refused; only allowed files copied; tokens → variables.

### Red-team / review findings this part
No new security vulnerabilities. Found and fixed: the template `url()` resolution mismatch (build
breakage, not exploitable — `..` is banned), the digital product-page bug, misleading sample data,
the Market layout problem.

## 5. Not built
Admin editors for attributes and templates, image uploads for products (galleries are
placeholders), range filters, faceted counts, a slide-over cart drawer, template previews in the CLI
beyond name/description.
