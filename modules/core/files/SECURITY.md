# Security of this store

This store was generated with security controls built in. They reduce risk; they do not make the
store "unhackable". You are responsible for your hosting, secrets and any code you change.

## What is built in

- Card data never touches this store: customers pay on the provider's hosted page (PCI SAQ-A scope).
- Prices, taxes and totals are always computed on the server from the database.
- Money is stored as integer minor units; quantities and amounts are range-checked.
- Payment webhooks: signature + timestamp checked, amount/currency/order matched, processed once.
- Stock is reserved atomically, so the last item cannot be sold twice.
- Central authorization, deny by default; customers can only see their own orders and data.
- Admin area requires the admin role AND two-factor authentication; access attempts are audited.
- Passwords: Argon2id, 12+ characters, breached-password check, rate-limited sign-in, no account enumeration.
- Sessions: HttpOnly, SameSite, Secure (on https) cookies; 8-hour lifetime; revoked on password reset.
- Every API route: strict input validation, CSRF origin check, rate limiting, generic error messages.
- Security headers: nonce-based Content-Security-Policy, HSTS (https), nosniff, frame-ancestors none, and more.
- The app refuses to start with missing, weak or unsafe configuration.
- Audit log of sign-ins, orders, payment problems, account export/deletion and admin access.
- Data export and account deletion for your customers (GDPR / DPDP readiness).

## Reporting a vulnerability in this store

Add your contact here (for example security@your-domain) and answer reports promptly.

## Reporting a vulnerability in the generator

See https://github.com/OWNER/REPO/security/advisories/new
