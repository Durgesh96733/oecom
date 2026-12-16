# Contributing

```bash
git config core.hooksPath .githooks   # secret scanning before every commit (needs gitleaks)
pnpm install
pnpm run ci                            # lint, typecheck, tests, manifest checks, suppression check
```

## Ground rules

- Never disable or weaken a security check to make CI pass. Fix the cause, or add a justified row
  to `docs/security/accepted-risks.md` and get it reviewed.
- Every new dependency needs a "what could go wrong" entry in `docs/security/dependency-reviews.md`.
- The pull request template's security checklist is required.

## Adding a module (outline; full guide comes in Phase 3)

1. Create `modules/<id>/module.json` and validate it with `pnpm validate:modules`.
2. Write `docs/threats/<id>.md` (STRIDE: Spoofing, Tampering, Repudiation, Information disclosure,
   Denial of service, Elevation of privilege) **before** any code.
3. List abuse cases in the manifest, each with a security test, and write those tests so they fail first.
4. Implement, run the scanners, then do a red-team pass: re-read the code as an attacker, add a failing test for each idea, fix.
5. Change `status` from `stub` to `stable` and remove its row from the accepted-risk register.

## Adding a question

Follow-up questions live in the module manifest (`questions`), with an optional `askWhen`
condition. Answers are validated by `validateFollowUps`. Text answers are normalized and checked
against strict allowlists.

## Releasing

1. Update the versions in `packages/core/package.json` and `packages/cli/package.json` (same
   version), and move the CHANGELOG's "Unreleased" entries under that version.
2. Push a tag `vX.Y.Z`. `.github/workflows/release.yml` runs the release gate (tests, manifests,
   suppressions, module docs, version and changelog, allowed stubs) and the package smoke test. It
   then publishes both packages with npm provenance and attaches a CycloneDX SBOM to the GitHub
   release.
3. Publishing needs an `npm` environment with an `NPM_TOKEN` secret (an automation token for the
   `@oecom` scope), or npm trusted publishing configured for this repository. Protect the
   environment with required reviewers.
