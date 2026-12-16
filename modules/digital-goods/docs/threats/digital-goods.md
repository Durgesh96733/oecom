# Threat model — `digital-goods`

Written before the code (Phase 3b). Adds: downloadable files kept in private storage, admin upload,
download grants created when an order is paid, signed + expiring + user-bound download links,
per-grant download limits, optional license keys, a public license-validation endpoint, and a
customer library.

## Assets

The files themselves (the product) · download grants and their counters · license keys · the
signing secret · the admin upload capability.

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Customer browser | `GET /api/downloads/[token]` | signed token | HMAC-SHA256 (constant-time compare), expiry ≤ 15 min, token's user must equal the signed-in user, grant owned, order still paid/fulfilled, atomic counter |
| Admin browser | `POST /api/admin/products/[id]/files` | multipart file | admin role + 2FA; size cap; extension AND magic-byte allowlist; random storage name; stored outside the web root |
| Anyone | `POST /api/licenses/validate` | a license key | strict schema; strict rate limit; answers only `{ valid }` |
| Payment webhook (core) | grant creation | paid order | grants created once per order line (unique constraint), inside the payment transaction |
| Store server | file storage | file bytes | path built only from a random hex key, never from input |

## Spoofing

| Threat | Mitigation | Test |
|---|---|---|
| Forged or modified download token | HMAC over the whole payload with a dedicated secret; any change fails verification | `digital-goods-downloads` |
| Using someone else's link while signed in as yourself | Token is bound to a user id that must equal the session user | `digital-goods-downloads` |
| Guessing license keys through the validation endpoint | ~125-bit CSPRNG keys; strict rate limit; answer carries no detail | `digital-goods-licenses` |

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Exceeding the download limit with parallel requests | Counter incremented with a conditional update (`used < limit`) before any byte is sent | `digital-goods-downloads` |
| Uploading an executable or HTML disguised as a PDF (polyglot / stored XSS) | Extension + magic-byte allowlist; served as `attachment` with `nosniff`, `CSP: sandbox` and the detected (not declared) type | `digital-goods-uploads` |
| Path traversal through file names or tokens | Storage path = fixed folder + 32-hex random key; display names sanitised; tokens carry ids only | `digital-goods-uploads` |
| Buying several copies of a single-licence product | Quantity is 1 unless license keys are enabled (one key per unit) | `digital-goods-delivery` |
| Buying a digital product that has no file yet | Refused when added to the cart | `digital-goods-delivery` |

## Repudiation

| Threat | Mitigation | Test |
|---|---|---|
| "I never received it" / disputed downloads | Grant records creation time and every counted download (`downloadsUsed`, `lastDownloadAt`) | `digital-goods-downloads` |
| Admin denies replacing a file | Upload writes an audit entry | `digital-goods-uploads` |

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| Downloading without paying | Grants only exist after the order is paid; links require a grant | `digital-goods-delivery` |
| Downloading after a refund | Download and validation re-check the order status every time | `digital-goods-downloads` |
| Files reachable by URL guessing | Files are outside `public/`; only the signed route serves them | `digital-goods-uploads` |
| License keys readable from a database dump | Keys stored as SHA-256 hash (for validation) plus AES-256-GCM ciphertext (to show the owner); never in plaintext | `digital-goods-licenses` |
| Links leaking through logs, referrers or shared screenshots | 15-minute expiry, user-bound, `Referrer-Policy` and `no-store` | `digital-goods-downloads` |
| Another customer's library | Library and export query by the session user only | `digital-goods-delivery` |

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| Huge uploads exhaust memory/disk | Content-Length required and capped (10 MiB) before reading; reading stops at the cap or at the declared length; a truncated multipart body is refused | `digital-goods-uploads` |
| Download floods | Per-grant limit plus the `standard` rate limit | `digital-goods-downloads` |
| Validation endpoint abuse | `strict` rate limit (10/min/IP) | `digital-goods-licenses` |

## Elevation of privilege

| Threat | Mitigation | Test |
|---|---|---|
| Customer or admin-without-2FA uploads files | Route access `admin` (role + 2FA) | `digital-goods-uploads` |
| Replayed payment webhook creates extra grants or keys | Grant unique per order line; core webhook idempotency | `digital-goods-delivery` |

## Red-team pass (Phase 3b)

| # | Finding | Fix | Test |
|---|---|---|---|
| RT-23 | The download route sets `Content-Security-Policy: sandbox`, but the store proxy overwrote it with the page CSP on the live server (unit tests call the handler directly, so they passed). A downloaded HTML-polyglot opened in the browser would have had the page policy, not `sandbox` | The proxy now gives every `/api/*` response a no-HTML policy (`default-src 'none'; …; sandbox`) that route handlers cannot change | `core-http` (proxy), live check |
| RT-24 | Next.js answers `HEAD` with the `GET` handler, so each `HEAD` used up a download (download managers send one first) | `HEAD` runs the same checks, returns headers only and never counts | `digital-goods-downloads` (failed first) |

## Out of scope (Phase 3b)

Object storage (S3 etc.) and CDN signed URLs (local disk only for v0.1), DRM/watermarking, licence
activation counting per device, streaming/partial downloads (Range requests).
