# Pre-launch security checklist

Work through every item before taking real orders.

## Configuration
- [ ] `APP_ENV=production`, `APP_URL` is your https domain (the app refuses http in production)
- [ ] `DATABASE_URL` points at PostgreSQL with TLS; the database user has only the rights it needs
- [ ] `AUTH_SECRET` is a fresh 32+ byte random value, different from development
- [ ] Stripe **live** keys set; webhook endpoint `https://<domain>/api/webhooks/payments` created in Stripe with the events
      `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`
      (stores with subscriptions also need the events listed in `docs/SUBSCRIPTIONS.md`).
      India stores using Razorpay instead: see `docs/INDIA.md` (live keys, webhook, GSTIN)
- [ ] `EMAIL_PROVIDER=resend` with a verified sending domain
- [ ] `TRUST_PROXY=true` only if a proxy you control sets `X-Forwarded-For`
- [ ] Secrets are stored in your platform's secret manager, never in the repository or image

## Accounts
- [ ] Create your own account, verify it, run `pnpm tsx scripts/make-admin.ts <email>`, then enable two-factor authentication
- [ ] No test accounts or test products remain; sample promo codes (WELCOME10), sample delivery windows and booking slots removed or replaced
- [ ] `STORE_TIME_ZONE` set if your country's default is wrong (delivery windows, bookings)

## Infrastructure
- [ ] TLS certificate valid; HTTP redirects to HTTPS
- [ ] Docker base images pinned by digest; container runs as the non-root `node` user
- [ ] Database backups enabled and a restore tested
- [ ] `scripts/expire-orders.ts` scheduled every 5 minutes
- [ ] If present: `scripts/purge-guests.ts` scheduled daily (guest checkout); `scripts/sync-supplier.ts` scheduled (dropshipping)
- [ ] A CDN or WAF in front for volumetric DDoS protection
- [ ] Logs are retained and someone watches `payment.rejected`, `payment.refund_needed`, `module.services-booking.refund_needed`, `module.dropshipping.deactivated_no_margin` and `admin.access_denied` audit events
- [ ] If you offer pay-later methods (cash on delivery, invoice terms): someone checks "Unpaid orders" in Admin daily and records payments only after the money has arrived

## Legal
- [ ] Terms of sale and privacy policy published and linked from checkout
- [ ] Contact for security reports added to SECURITY.md
