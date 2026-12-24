---
name: verify-secret-santa
description: Drive the Secret Santa web app in a real browser the way its users do (log in by email, host a party, invite people, draw names, see your own recipient) and capture proof (screenshots, ARIA snapshots, emails, database rows). Use to prove a change works in the running app, beyond unit tests, or to reproduce a bug a user reported.
---

# Verify Secret Santa

The app is a server-rendered web UI (Hono on Cloudflare Workers, D1, Better Auth). Users touch only the browser: forms, links from emails, popovers. There is no public API or CLI. A verification run is a short Playwright **journey** you write, run against a fresh copy of the app, and keep the evidence of.

It reuses the end-to-end tests' harness (`tests/e2e/`, described in `docs/testing.md#end-to-end-tests`): the same server, people, inbox and selectors. Read that section once if anything below surprises you.

## Rules

- **Port 8788 only.** Port 8787 and `.wrangler/state/` belong to the developer's own `bun run dev`: never drive, stop or reset them.
- **Never** run `bun run deploy`, `bun run db:migrate:remote`, or any `wrangler` command without `--local`. Nothing in a run may reach Cloudflare or send real email: the run uses console email and a fake Turnstile, and its browsers block every other outside request.
- **Stop only what you started**, through `scripts/cleanup.sh`, which stops this skill's process group and nothing else. Never kill by name or by port.
- **Privacy is part of the proof.** Nobody may see a pairing but their own. Prove a draw through each person's own reveal page and emails, never by reading `assignments`: `selectRows` refuses to.
- One run at a time: a run and `bun run test:e2e` share port 8788 and `.wrangler/e2e/`. If the doctor says 8788 is held by something else, wait or ask; don't stop it.

## Launch

There's no server to start by hand: `scripts/run.sh` launches one per run and stops it at the end.

```sh
.agents/skills/verify-secret-santa/scripts/run.sh <journey> [playwright options]
```

What happens, in order (`tests/e2e/server.ts`, Playwright's global setup):

1. It refuses to start if anything answers on 8788.
2. It wipes `.wrangler/e2e/`, then migrates a fresh local D1 there (`wrangler d1 migrations apply santa --local --persist-to .wrangler/e2e/state`).
3. It starts `wrangler dev --port 8788` with fixed test values (`.wrangler/e2e/e2e.env`, never `.env`), console email, and a fake Turnstile siteverify on a random localhost port. The server log goes to `.wrangler/e2e/wrangler.log`.
4. Ready means usable: `GET /login` answers. The setup then makes the accounts through the real pages: the platform owner (`owner@example.test`) signs up and invites the organiser **Hana Host** (`hana-host@example.test`), who accepts. Her login is saved in `.wrangler/e2e/host.json`.
5. Your journey runs, in Chromium unless you pass `--project=firefox` or `--project=webkit`.
6. Playwright's teardown stops `wrangler dev` and the fake siteverify.

Starting takes about 5 seconds before your journey runs. Data never carries over between runs: every run starts from an empty database plus those two accounts.

To watch by eye: `SLOWMO=400 scripts/run.sh <journey> --headed` (waits 400 ms before each browser action). `await page.pause()` in a journey stops there and opens Playwright's inspector.

## Doctor

Run this first, and again whenever anything looks off. It only reads.

```sh
.agents/skills/verify-secret-santa/scripts/doctor.sh
```

It reports:

- the build (commit, and whether there are uncommitted changes);
- the Playwright version, and whether `node_modules` and the vendored editor (`public/vendor/trix/`) are there;
- who holds port 8788: free (ready), this skill's run (then `GET /login` must answer 200), or something else (stop: don't run);
- whether the developer's server is up on 8787, which is only reported and left alone.

Exit 0 means go. Exit 1 prints each `PROBLEM:` to fix first.

## Drive

Write the journey in `.wrangler/verify/journeys/<name>.spec.ts` (git-ignored, and removed by cleanup), then run it with `scripts/run.sh <name>`. Start from this:

```ts
// What this proves, from the user's point of view.
import { capture, saveEmails, selectRows } from '../../../.agents/skills/verify-secret-santa/evidence'
import { createParty, expect, test, unique } from '../../../tests/e2e/fixtures'

test('the host creates a party and sees it on their list', async ({ host, newPerson, inbox }) => {
	const { page } = host // Hana Host, logged in, on her home page ("Hi Hana Host 👋")
	const name = unique('Office party')

	await page.getByRole('link', { name: 'Create a party' }).click()
	await page.getByLabel('Party name', { exact: true }).fill(name)
	await page.getByRole('button', { name: 'Create party' }).click()
	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
	await capture(page, 'party created', `created "${name}" from the Create a party form`)

	await page.goto('/')
	await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible()
	await capture(page, 'on the list', 'went back to the home page')
	selectRows('the party row', `SELECT name, status FROM parties WHERE name = '${name}'`)
})
```

What the fixtures give you (`tests/e2e/fixtures.ts`, `people.ts`):

- `host`: Hana Host, an organiser, logged in. Only organisers and the platform owner can create parties: someone from `newPerson` can't. She's shared by every journey in a run, so **never log her out**, and name parties with `unique()`.
- `newPerson('Ann')`: someone new, in a browser of their own with their own IP, and a fresh address (`ann-1a2b3c4d@example.test`). `person.logIn()` logs in from the login page: a code for a new account, the emailed link for an existing one. `person.open(link)` opens a link from an email.
- `inbox`: emails, read from the server log. `inbox.link(address, /^\/i\//)` waits up to 10 seconds for the next email to that address with a matching link, `inbox.code(address)` for a 6-digit code, and `inbox.next(address, matches)` for any email. Each email is read once.
- `createParty(host, name)`: a party with only a name, leaving the host on its page.

Every browser fails the journey on anything the security policy blocks, any script error and any failed request (`newBrowser` in `people.ts`). A journey that passes had none.

Handles: use what a person sees, meaning roles, accessible names, labels and text (`getByRole`, `getByLabel`, `getByText`), and route paths. The one class worth using is `p.recipient`, the reveal card's name. The recipes in `features/` give the real ones per feature.

Type-check a journey before running it: `bun check -p .agents/skills/verify-secret-santa`. While a journey file exists, `bun lint` and `bun fmt --check` see it too, so keep it clean, or run cleanup first.

## Evidence

Everything goes to `.wrangler/verify/evidence/<run>/<browser>/<journey>/`. `run.sh` prints the folder; `<run>` is a UTC timestamp unless you set `VERIFY_RUN`. The helpers are in `evidence.ts`:

- `capture(page, step, action)` saves a numbered full-page screenshot (`NN-step.png`) and the page's ARIA snapshot (`NN-step.aria.yml`), and logs the action and the address it landed on (`steps.log`). Call it after each meaningful action, so the proof shows the action and the state it led to, not only the last screen.
- `saveEmails(...addresses)` saves every email sent to those addresses so far (`emails.txt`). Emails are side effects: prove the ones a journey should send, and check that the ones it shouldn't send never arrive.
- `selectRows(label, sql)` runs one read-only `SELECT` on the run's local D1 and saves the rows (`db.txt`). It refuses anything else, and anything on `assignments`.
- The journey file itself is copied in on first capture, as `<journey>.spec.ts.txt`, so the evidence says exactly what was run without `bun lint` reading it.
- Playwright's own output (traces of failed tests) goes to `.wrangler/verify/results/`, which cleanup removes. Copy a trace into the evidence folder if you need to keep it.

Proof standards:

- Go through the real user path: the pages, forms and email links. No test-only endpoints, no writing to the database to set something up, and no setting cookies by hand.
- Show a change from a second, read-only view: reload, open it from another page, or look as another person.
- The only stand-ins are where the production boundary already is: email (console mailer) and Turnstile (stub widget plus fake siteverify). Google sign-in can't be driven, because the browser may not leave the machine: say so, don't fake it.
- If a journey can't reach a state from the seed data (two accounts and an empty database), it fails with the reason. Add the reason to that feature's `Gotchas`; never weaken the journey to make it pass.

## Cleanup

Run after every run, including failed and interrupted ones:

```sh
.agents/skills/verify-secret-santa/scripts/cleanup.sh
```

It stops this skill's process group if any of it is still running (Playwright, `wrangler dev`, workerd), first with TERM and then KILL after 10 seconds. It then removes `.wrangler/verify/journeys/`, `.wrangler/verify/results/` and `.wrangler/e2e/`. It keeps `.wrangler/verify/evidence/`. Clean up once you're done, not between reruns: it deletes the journeys too. To get one back, copy `<journey>.spec.ts.txt` from its evidence folder into `.wrangler/verify/journeys/` as `<journey>.spec.ts`. If something it didn't start still holds port 8788, it leaves that and `.wrangler/e2e/` alone and exits 1.

## Helpers

All of them are run from the repository root. The scripts are executable.

| Helper | Run it | What it does |
|---|---|---|
| `scripts/doctor.sh` | `.agents/skills/verify-secret-santa/scripts/doctor.sh` | Read-only check: ready to run? |
| `scripts/run.sh` | `.agents/skills/verify-secret-santa/scripts/run.sh <journey> [--project=…] [--headed] [-g "<title>"]` | Fresh app on 8788, runs the journey, stops the app, prints the evidence folder |
| `scripts/cleanup.sh` | `.agents/skills/verify-secret-santa/scripts/cleanup.sh` | Stops what a run left behind, removes scratch, keeps evidence |
| `evidence.ts` | `import { capture, saveEmails, selectRows } from '../../../.agents/skills/verify-secret-santa/evidence'` | Proof helpers for journeys |
| `playwright.config.ts` | used by `run.sh` | Journeys in `.wrangler/verify/journeys/`, `tests/e2e/server.ts` as the global setup |

## Feature map

`features/README.md` lists the features and how to drive each one. It's the maintained source: when a change touches a feature, prove every entry point its file lists, and update the file when the app changes.
