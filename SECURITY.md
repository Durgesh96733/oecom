# Security Policy

## Reporting a vulnerability

**Please do not open a public issue.** Report privately through GitHub:
**Security → Report a vulnerability** on this repository (private vulnerability reporting is enabled).

Include what you found, how to reproduce it, and which version or commit you tested.
Reports about the generator **and** about stores it generates are both in scope.

## What to expect

| Step | Target |
|---|---|
| Acknowledgement | within 3 business days |
| Initial assessment and severity | within 7 days |
| Fix for critical / high | within 30 days, coordinated disclosure after release |
| Fix for medium / low | next scheduled release |

We will credit you in the advisory unless you prefer otherwise.

## Supported versions

Only the latest minor release receives security fixes during 0.x.

## Scope and honesty

This project uses multiple independent scanners and adversarial tests (see `docs/security/`).
Passing them means none of those checks found a problem — **not** that the software is free of
vulnerabilities. Store owners remain responsible for hosting, secrets, TLS and their own changes.
