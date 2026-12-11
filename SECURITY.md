# Security Policy

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

- **Preferred:** email **pratikprasad1813@gmail.com** with a description of the issue, the affected
  route/component, steps to reproduce, and (if relevant) a proof of concept.
- **Alternative:** use GitHub's private reporting on this repository
  (Security → Report a vulnerability) if private vulnerability reporting is enabled.

You should receive an acknowledgement within a few days. We will confirm the issue, work on a fix,
and credit reporters who want attribution (unless you prefer to stay anonymous). We ask for a
reasonable disclosure window (typically 90 days) before public disclosure.

## Scope

In scope: the Folio web app, API routes, desktop app, and first-party dependencies as shipped from
this repository. Out of scope: denial-of-service, social engineering, physical attacks, vulnerabilities
in third-party services (Google, GitHub, your AI provider, hosting providers), and issues requiring
access to another user's account beyond demonstrating a cross-account access bug in a test account.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 3.x     | ✅ current |
| < 3.0   | ❌ please upgrade |

## Hardening notes (V3.0)

- Fail-closed encryption keys in production (`src/lib/crypto.ts`)
- Enforcing CSP + HSTS + X-Frame-Options + Permissions-Policy (`next.config.ts`)
- CSRF: Origin/Sec-Fetch validation on cookie-authenticated mutations (`src/lib/auth.ts`)
- Rate limits on sign-in/sign-up, demo workspaces, and Folio AI generation
- Signup bot protection: honeypot + optional Cloudflare Turnstile
- CI runs lint, typecheck, build, unit, desktop-sync, and auth/deletion/AI integration tests
