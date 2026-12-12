# Security policy

Folio is open source and free. We take the safety of people's workspaces seriously.

## Reporting a problem

Please report security problems **privately**, not in a public issue:

1. Open the repository's **Security** tab and choose **Report a vulnerability**
   (https://github.com/PratikPrasad1813/FOLIO/security/advisories/new).
2. Describe what you found, how to reproduce it, and what an attacker could do with it.
   Please do not include real people's data.

We aim to reply within 7 days. We will tell you when it is fixed and, if you wish, credit you.
Please give us a reasonable time to fix a problem before you share it publicly.

## Supported versions

Only the latest release (3.x) receives security fixes.

## What is covered

The Folio website and API in this repository, and the Folio desktop app. Problems in a
third-party service Folio connects to (Google, GitHub, your hosting or AI provider) should be
reported to that service.

## How Folio protects people (summary)

- Passwords are hashed (scrypt); sessions use HTTP-only, SameSite cookies; the desktop app uses
  short-lived tokens kept on the device.
- Every change to data from a browser must come from Folio's own pages (origin check), and sign-in
  attempts are rate limited per visitor and per account.
- Folio AI keys and Google tokens are stored encrypted (AES-256-GCM) and are never sent back to the
  browser.
- The website sends security headers (Content-Security-Policy, Strict-Transport-Security,
  X-Frame-Options, Permissions-Policy, Referrer-Policy, X-Content-Type-Options).
- Every pull request runs lint, type checks, tests, a dependency check and a build.

No software is perfectly secure; if you see something that looks wrong, please tell us.

## If you run your own copy

- Set `FOLIO_ENCRYPTION_KEY` (and keep the same value on every server that shares your database).
- Set `APP_URL` to your site's public address.
- Keep `.env` files out of Git. Rotate any key that was ever pasted into a chat, ticket or commit.
- Optional but recommended for public sites: add the Cloudflare Turnstile keys to protect sign-up.
