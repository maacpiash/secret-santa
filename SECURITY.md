# Security policy

Secret Santa is a small, open-source web app for running gift swaps with private draws. One person maintains it in their spare time. It runs as a single deployment, at <https://santa.ahadchowdhury.com>, on Cloudflare Workers. Reports are welcome, and are answered as quickly as one person can.

## Supported versions

There are no releases. Only what's deployed, built from the latest `trunk`, is supported. A fix goes out as a new deployment, not as a patched version.

If you run your own copy (the code is under the [AGPL](LICENSE)), report problems in the code here; anything about how your instance is set up is yours to fix.

## Reporting a vulnerability

**Please don't open a public issue, discussion or pull request for a vulnerability.**

Report it privately through GitHub: on this repository's **Security** tab, choose **Report a vulnerability**, or go straight to <https://github.com/maacpiash/secret-santa/security/advisories/new>. Only the maintainer can see it.

Include what you can of:

- what an attacker can do, and what they need first (an account, a host's role, a link);
- the steps to reproduce it, with requests or a short script if you have them;
- the commit, or the page and date on the live site, where you saw it;
- whether you'd like credit, and under which name.

## What to expect

- A reply within 7 days, saying whether the report is confirmed.
- Updates while it's being fixed, and a note when the fix is deployed.
- Once it's fixed, a published advisory crediting you, unless you'd rather stay anonymous.

Please give the fix time to be deployed before you disclose anything publicly. If a report is declined, you'll be told why.

## What matters most

The app's core promise is that **nobody sees a pairing but their own**: each person sees only who they're buying for, and hosts and the platform owner never see who drew whom. A way around that is the most serious kind of report. So are:

- logging in as someone else, or getting around the one-time codes and magic links;
- signing up, or joining a party, without an invite, a share link or a host's approval;
- acting as a host of a party you don't host, or as the platform owner;
- seeing another person's email address, or a party you're not in;
- script injection, for example through the rich-text party messages, which are cleaned on the server;
- cross-site request forgery, or getting around the Content Security Policy;
- personal data or secrets in logs, emails or responses.

[docs/product-rules.md](docs/product-rules.md) has the rules the app enforces, [docs/auth.md](docs/auth.md) how logging in works, and [docs/abuse-protection.md](docs/abuse-protection.md) the limits on each route.

## Out of scope

- Denial of service, and floods or load testing: Cloudflare absorbs floods, and testing them harms everyone using the site.
- Being able to reach a rate limit, unless you can get around it.
- Missing security headers, or best-practice notes, without a way to exploit them.
- Self-XSS, clickjacking on pages with no state-changing action, and attacks that need a compromised device or browser.
- Known vulnerabilities in dependencies without a way to exploit them here. CI checks the dependencies that ship against public advisories every week, and whenever they change.
- Social engineering, phishing, and anything aimed at the maintainer's or Cloudflare's accounts.
- Reports from automated scanners without a working proof of concept.

## Testing safely

Test against your own copy wherever you can: it runs locally with test email and no real users (see [docs/development.md](docs/development.md)). If you test the live site:

- use only accounts and parties you created, and stop as soon as you can see someone else's data. Don't keep it, and say in your report what you saw;
- send invites and login emails only to addresses you own;
- don't run automated scanners or high request volumes against it;
- don't change or delete anything that isn't yours.

Research done in good faith and within these rules is welcome. The maintainer won't take action against you for it.
