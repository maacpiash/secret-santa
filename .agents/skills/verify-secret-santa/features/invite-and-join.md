# Invite and join

A host brings people into an open party. Invites go by email: each link names the address it's for, and the person signs up or logs in, then joins. The share link goes in a group chat instead: anyone who opens it can ask to join, and a host approves them. A new share link is shown once, and making another turns off the old one.

## Sub-features

- `invite-send` sends invites to several addresses, as guests or co-hosts, from **Invite by email**.
- `invite-accept` opens the invite link, logs in or signs up, and joins the party.
- `share-create` shows a new share link once, on the party page. A refresh shows that the link is on, but not the link.
- `share-ask` opens the share link, logs in or signs up, and asks to join. The person is then pending.
- `share-approve` shows the host the pending person under **Waiting for approval** and lets them approve, which puts them in **People**.
- `share-off` turns off the share link, after which it no longer works.

## How to get to it (user POV)

- Party page → **Invite by email** (owners).
- The invite email's link, `/i/<token>`.
- Party page → **Create a share link** and **Turn off the share link** (owners).
- The share link, `/p/<token>`, pasted into a browser.

## Driving it with Playwright

Preconditions:

- Baseline state. `await createParty(host, unique('Office party'))` leaves the host on the party page. Note its path: `partyPath = new URL(page.url()).pathname`.
- `ann = await newPerson('Ann')` and `cat = await newPerson('Cat')`, logged out.

- **Send invites.** `page.getByRole('link', { name: 'Invite by email' }).click()`, then `getByLabel('Email addresses, one per line').fill(ann.email)`, `getByLabel('Invite as').selectOption('Guest')` and `getByRole('button', { name: 'Send invites' }).click()`. The page shows `Sent 1 invite.` ("Sent 2 invites." for two).
- **Several at once, and a co-host.** Fill the box with addresses joined by `\n`; **Invite as** applies to all of them. For a co-host, `selectOption({ label: 'Co-host (can manage the party)' })`. Under the form, each invite's `listitem` (filter by its email) shows `· Guest ·` or `· Co-host ·`, and `selectRows` on `invites` shows `role` as `guest` or `owner`. The co-host's invite page says `has invited you to join this Secret Santa as a co-host`; a guest's doesn't mention co-hosts.
- **Accept.** `ann.open(await inbox.link(ann.email, /^\/i\//))` shows `Hana Host has invited you`. Click `getByRole('link', { name: 'Log in or sign up to accept' })`, run `ann.logIn()`, then click `getByRole('button', { name: 'Join the party' })`. Ann sees the party heading, and the host sees Ann under **People** after a reload. A co-host shows there as `· Host`, and sees **Invite by email** on the party page; a guest doesn't.
- **Create a share link.** On the party page, `getByRole('button', { name: 'Create a share link' }).click()`. The URL is the party page again (`partyPath`), and `getByRole('textbox', { name: 'Share link' }).inputValue()` matches `/^http:\/\/localhost:\d+\/p\//`. `page.reload()` shows no `Share link` textbox, but does show `The share link is on.`
- **Ask to join.** `cat.open(new URL(shareLink).pathname)`, click `getByRole('link', { name: 'Log in or sign up to join' })`, run `cat.logIn()`, then click `getByRole('button', { name: 'Ask to join' })`. Cat sees `A host needs to approve you`.
- **Approve.** The host reloads and sees `getByRole('heading', { name: 'Waiting for approval (1)' })`. Click `getByRole('listitem').filter({ hasText: 'Cat' }).getByRole('button', { name: 'Approve' })`. The heading `People (n)` counts Cat.
- **Turn it off.** `getByRole('button', { name: 'Turn off the share link' }).click()`. `The share link is on.` is gone, and `selectRows` shows `join_token_hash` is `null` for the party. A new person opening the old link sees the heading `Link not working`, and no **Log in or sign up to join**.

## Gotchas

- Invites and share links work only while the party is open. Lock it after these steps, not before.
- The share link is shown once only. Read `inputValue()` straight after creating it; it can't be shown again, and making another turns this one off.
- Someone who is declined or removed can't come back through the share link. Use a fresh `newPerson`.
- An invite email for an address that already has an account still goes through **Log in or sign up to accept**, but `logIn()` then uses the magic link instead of a code.
- Someone who opened a live invite for one address and logs in with another is told the invite is for the other address, and nothing is sent.
