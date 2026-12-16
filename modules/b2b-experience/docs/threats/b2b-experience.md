# Threat model — `b2b-experience`

Written before the code (Phase 3d). Adds company accounts on top of customer accounts: a company
(approved by the store owner before it gets anything business-only), members with roles
(`admin`, `approver`, `buyer`), e-mail invitations, a purchase-order (PO) checkout step, company
order history, printable invoices and "order again".

The company is a **tenant boundary**: everything company-scoped is loaded through the caller's
own membership, read fresh from the database on every request (never from the session).

## Assets

Company membership and roles · company order history and invoices (names, addresses, amounts,
PO numbers) · invitation tokens · the "approved company" flag (it unlocks wholesale prices in
`b2b-wholesale`).

## Trust boundaries

| From | To | Data | Validation |
|---|---|---|---|
| Verified customer | `POST /api/company` | company name, tax id | verified e-mail; not already a member; strict schema; created as `pending` |
| Store admin (role + 2FA) | `POST /api/admin/companies/[id]/approve` | company id | admin route; audited |
| Company admin | `PATCH /api/company`, invites, member role/removal | role, limits, e-mail | membership + role from the database; own company only; last-admin and self-change rules |
| Invitee | `POST /api/company/invites/accept` | invitation token | 256-bit token, stored hashed, single use, 7-day expiry, bound to the invited e-mail (must match the signed-in, verified account) |
| Company member | invoice page, order history, reorder | order id | order must belong to the caller's company (404 otherwise) |
| Checkout | `company-po` step | PO number | strict pattern, length cap; only for company members |

## Spoofing

| Threat | Mitigation | Test |
|---|---|---|
| Anyone "creates" a company and gets business treatment | New companies are `pending` until the store admin approves them; pending companies get no business-only features | `b2b-experience-company` |
| Stolen/forwarded invitation link joins someone else | Token bound to the invited e-mail; accepting requires a signed-in, verified account with that e-mail; single use; expires | `b2b-experience-invites` |
| Removed member keeps access through an old session (B2BX-03) | Membership and role are read from the database on every request; nothing is cached in the session | `b2b-experience-stale-session` |

## Tampering

| Threat | Mitigation | Test |
|---|---|---|
| Member promotes themselves or changes their own role (B2BX-02) | Only company admins change roles; nobody changes their own role; the last admin cannot be demoted or removed | `b2b-experience-role-escalation` |
| Mass assignment (`companyId`, `status`, `role` in bodies) | Strict schemas; company id always from the caller's membership | `b2b-experience-company` |
| PO number used for markup/CSV injection | Strict character set, 40 chars; rendered as text | `b2b-experience-company` |

## Repudiation

| Threat | Mitigation | Test |
|---|---|---|
| "I didn't invite/remove/promote them" | Company creation, approval, invites, accepts, role changes and removals are audited | `b2b-experience-role-escalation` |

## Information disclosure

| Threat | Mitigation | Test |
|---|---|---|
| Member of company A opens company B's invoice (B2BX-01) | Invoice page loads the order, then requires `order.companyId` = caller's company; 404 otherwise | `b2b-experience-invoice-idor` |
| Enumerating companies / members | No listing endpoints; member list only inside the caller's own company | `b2b-experience-invoice-idor` |
| Invitation tokens in the database | Only SHA-256 hashes stored | `b2b-experience-invites` |

## Denial of service

| Threat | Mitigation | Test |
|---|---|---|
| Invitation flood (spam to arbitrary addresses) | Company admins only, approved companies only, `strict` rate limit, at most 20 open invitations per company | `b2b-experience-invites` |

## Elevation of privilege

| Threat | Mitigation | Test |
|---|---|---|
| Buyer manages members or settings | Company-admin role required, checked per request | `b2b-experience-role-escalation` |
| Joining a second company to mix tenants | One company per user (unique membership) | `b2b-experience-invites` |

## Out of scope (Phase 3d)

Self-service company deletion (store admin handles it), SSO/SCIM, tax-exempt certificates,
multiple ship-to addresses per company, invoice PDFs (the invoice is a printable HTML page).
