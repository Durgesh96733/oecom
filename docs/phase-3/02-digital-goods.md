# Phase 3b — `digital-goods` module

Status: **complete and approved 2026-12-08** (incl. 24-hour release-age rule and pins). Date: 2026-12-08.
Order followed: threat model (`modules/digital-goods/docs/threats/digital-goods.md`) → code →
security tests → scanners → red-team pass.

## 1. What the module adds

| Area | What |
|---|---|
| Data model | `DigitalAsset` (one private file per product: random storage key, detected type, size, SHA-256), `DownloadGrant` (one per paid order line, limit + counter), `LicenseKey` (hash + AES-256-GCM ciphertext, status); extends `Product.digitalAsset`, `User.downloadGrants`, `Order.downloadGrants` |
| Checkout | No extra steps: a digital-only cart goes cart-review → account → review → payment → confirmation |
| Delivery | Grants (and license keys) are created **inside the payment transaction**, once per order line (unique), so replayed or concurrent webhooks cannot duplicate them |
| Downloads | Signed links (HMAC-SHA256, 15 min, bound to the buyer's user id) → ownership, order status (paid/fulfilled) and limit re-checked on every request; atomic counter; `attachment`, `nosniff`, `no-store`, sandbox CSP |
| Uploads | Admin (role + 2FA) only; multipart; Content-Length required, 10 MiB cap while reading; type from the file's bytes (PDF, EPUB, ZIP, MP3, MP4, PNG, JPEG) + matching extension; random file name outside `public/`; old file removed; audited |
| License keys | Optional (owner answer). 25 symbols × 5 bits = 125 bits from `crypto.randomBytes`, no modulo bias; public `POST /api/licenses/validate` answers only `{valid}`, rate limited |
| Rules | A digital product without a file cannot be sold; one copy per order unless license keys are on (then up to 10); checked when added **and** again when the order is created |
| Layouts | Delivery note on product pages, "Your downloads" library in the account, "Digital files" upload list in admin |
| Owner answers | `downloadLimit` (1–50, default 5), `licenseKeys` (default off) |
| Env | `DOWNLOAD_SIGNING_SECRET` (required, 32+ random chars, refused if weak), `STORAGE_DIR` (optional) |
| Docs in the store | `docs/DIGITAL-GOODS.md`: storage/backups/volume, secret rotation impact, limits |

## 2. Changes outside the module (small; please confirm)

| Change | Why |
|---|---|
| `StoreHooks.onOrderPaid` (core) | Grants must be created in the same transaction that marks the order paid (part of the D14 hook set) |
| Audit actions may be `module.<id>.<action>` | Modules can audit without core listing their actions |
| **Every `/api/*` response gets `default-src 'none'; …; sandbox`** (proxy) | Red-team RT-23 (below) |
| **`minimumReleaseAge: 1440` in the generator and every store** (`pnpm-workspace.yaml`) | Supply chain: pnpm refuses versions published < 24 h ago. It found that three of our own pins were < 24 h old, so `next` 16.5.1 → **16.5.0**, `better-auth` 1.7.30 → **1.7.29**, `typescript-eslint` 8.75.0 → **8.74.0**. I read the newer releases' notes: their fixes concern features we do not use (JWT/OAuth-provider/passkey plugins). For an urgent security release, the policy is to add a dated `minimumReleaseAgeExclude` entry with a review note |
| Generated `docker/build.env` + Dockerfile sources it | **Bug found**: the Docker build stage only had core's placeholder variables, so `next build` failed for any store with a module secret. The generator now writes a placeholder for every required variable of the active modules (never real secrets; not in the final image). CI now builds the Docker image for every matrix store and checks the container refuses to start without real secrets |
| Store `.gitignore`/`.dockerignore` ignore `storage/` and `tests/.tmp/`; image creates `/app/storage` for a volume | Private files must never be committed or baked into an image |
| Core env test now covers module secrets generically | Every required module secret is refused when missing/short/placeholder/low-variety |

## 3. Generated example and variance diff

| | Physical (01) | Digital (02) | Hybrid physical+digital (06) |
|---|---|---|---|
| Active modules | core, physical-goods | core, digital-goods | core, digital-goods, physical-goods |
| Data models | 18 (+ Variant, Address, ShippingMethod, Shipment) | 17 (+ DigitalAsset, DownloadGrant, LicenseKey) | 21 (both) |
| Checkout | … account → **shipping-address → shipping-method** → review … | cart-review → account → review → payment → confirmation | shipping steps only when the cart has physical items |
| Layout slots | variantPicker, shippingInfo, shippingEstimate, addresses, orderDetail.shipping, admin.shipments | deliveryInfo, **account.library**, **admin.digitalFiles** | both sets |
| API routes | 12 (+ addresses ×2, admin ship) | 12 (+ downloads, license validate, admin file upload) | 15 |
| Required secrets | AUTH_SECRET | AUTH_SECRET, **DOWNLOAD_SIGNING_SECRET** | both |
| Files | 160 | 151 (no physical-goods code) | 178 |
| Security tests | 13 files, 120 tests | 12 files, 130 tests | 17 files, 158 tests |

End-to-end on the running digital store (HTTP, real server): adding 2 copies refused (400) → 1 copy
→ checkout → library empty before payment → test payment → library shows "Download (5 of 5 left)"
→ download 200, `application/pdf`, `attachment; filename="field-guide-ebook.pdf"`, `nosniff`,
`private, no-store`, sandbox CSP → same link: other signed-in user **404**, anonymous **401** →
owner: 4 more 200s, then **410** → 3 × HEAD: still 5 left (after the RT-24 fix). Admin with 2FA:
2 KB and 9 MiB PDFs stored; 11 MiB refused, HTML-as-PDF and SVG refused (415). Customer upload 403.

## 4. Security report

| Check | Result |
|---|---|
| Digital store tests | **130/130** (91 core + 39 digital, incl. 2 red-team) |
| Physical store (regression) | **120/120** |
| Hybrid store 06 (both modules) | **158/158** |
| Repo tests | **419/419** (incl. new variance and build.env tests) |
| Type-check (stores, strict) | Clean |
| Production build + bundle secret scan | Built; 0 problems |
| Docker build stage with placeholders only (simulated: no `.env`, `docker/build.env` sourced) | Builds; real Docker build runs in CI |
| Semgrep custom rules (repo modules + 01 + 02 stores) | 0 findings |
| gitleaks (repo; store staged files) | No leaks |
| pnpm audit (01, 02, 06) | No known vulnerabilities |
| ESLint (repo) | 0 errors, 41 warnings: +5 `detect-non-literal-fs-filename` in `files.ts` (paths are built only from a validated 32-hex key under a fixed root); 2 bidi warnings removed by writing U+202E as an escape |
| actionlint | Clean |
| Public Semgrep packs | **Not run here**: semgrep.dev is blocked from this workspace (proxy 403). They run in CI |
| CodeQL, Trivy, Grype, TruffleHog, Docker image build, ZAP, Nuclei | Not run here; run in CI |

**Suppressed findings:** none. New accepted risks: `risk:download-no-resume`,
`risk:upload-10mib`, `risk:license-key-rotation`, `risk:local-file-storage`.

### Abuse cases → tests
DIG-01 forged/tampered/truncated/expired tokens, other user's token, token signed for me on another
user's grant, anonymous 401 · DIG-02 limit with 8 parallel requests (exactly 3 of limit 3 succeed),
refunded/cancelled orders, missing file not counted · DIG-03 no grant before payment, replayed /
second / concurrent events create one grant, mismatched payment creates none, library and export
scoped, deletion removes grants · DIG-04 HTML-as-PDF, SVG, EXE, wrong/double/missing extension,
oversized (declared and actual), lying Content-Length, extra form fields, traversal and header
injection in names, content-based detection · DIG-05 anonymous 401 / customer 403 / admin without
2FA 403 / cross-site 403, audited replacement · DIG-06 one key per unit, format, uniqueness over
2,000, no plaintext in DB, tampered ciphertext rejected, validation answers only `{valid}`,
revoked/refunded keys invalid, strict input, rate limit, no extra keys on replay · DIG-07 no file
→ cannot add, quantity cap, file removed after adding → order refused.

### Red-team pass — two real bugs (plus the Docker build bug above, found while checking deployability)
| # | Finding | Fix |
|---|---|---|
| RT-23 | The download route set a `sandbox` CSP, but on the **live server** the proxy replaced it with the page CSP. Unit tests passed because they call the handler directly — found only by the HTTP end-to-end run | Every `/api/*` response gets a strict no-HTML policy from the proxy; tested in `core-http` and confirmed live |
| RT-24 | Next.js answers `HEAD` with the `GET` handler: each `HEAD` **used up a download** (confirmed live: 3 HEADs → "2 of 5 left") | HEAD does the same checks, returns headers only, never counts. Test failed first, passes now; live: "5 of 5 left" |

## 5. Not built in this module
Object storage / CDN signed URLs, resumable (Range) downloads, files over 10 MiB, DRM/watermarking,
per-device licence activation, purchase e-mail with the library link, admin UI for raising a
buyer's download limit or revoking a key (database only for now), partial refunds.

## 6. Assumptions
Buyers must have an account (core checkout already requires sign-in); a refund or cancellation
removes access immediately; one file per product.
