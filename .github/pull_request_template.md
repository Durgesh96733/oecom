## What changed and why

<!-- one or two sentences -->

## Security checklist (required — reviewers will not merge with unchecked items)

- [ ] New/changed module: threat model (`docs/threats/<id>.md`) written or updated **before** code
- [ ] Every new abuse case has a failing-first test in `tests/security/`
- [ ] All request input (body, query, params, headers, webhooks, files) validated with zod `.strict()`
- [ ] New routes declare `access` and, if parameterised, a policy `resource` (deny-by-default)
- [ ] Money stays integer minor units and is computed server-side
- [ ] No `eval` / `Function` / dynamic import / shell / raw SQL / unsanitized HTML
- [ ] No secrets, tokens or real customer data in code, fixtures, logs or screenshots
- [ ] New dependency? "What could go wrong" review added to `docs/security/dependency-reviews.md`
- [ ] Any scanner suppression has a row in `docs/security/accepted-risks.md`
- [ ] No security check was disabled or weakened to make CI pass

## Testing

<!-- what you ran; paste scanner summaries if relevant -->
