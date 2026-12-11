# Product rules

The rules the app enforces. If code and this document disagree, ask before changing either.

## Roles

There are two independent kinds of role.

**Platform role** (`user.role`, one per account)

| Role | Who | Can |
|---|---|---|
| `admin` | The **platform owner**. Exactly one, set by `PLATFORM_OWNER_EMAIL` at sign-up. | Everything an organiser can, plus invite organisers and see the cross-party overview |
| `organiser` | Invited by the platform owner | Create parties |
| `user` | Everyone else | Join parties they're invited to or have a link for |

**Party role** (`party_members.role`, one per person per party)

| Role | Can |
|---|---|
| `owner` | Manage that party: settings, share link, invites, approvals, co-hosts, lock/unlock, draw. A party can have several owners (co-hosts). |
| `guest` | Take part; see their own recipient after the draw |

Creating a party makes you its first owner. A party must always keep at least one approved owner.

## Party lifecycle

```
open ──lock──► locked ──draw──► drawn
  ▲ ▲            │                │
  │ └──unlock────┘                │   (allowed until the draw)
  └──────draw cancelled───────────┘   (a drop-out would leave only 2, or can't be repaired)
```

| Status | Joining | Approving / removing members | Changing who's in the draw | Draw |
|---|---|---|---|---|
| `open` | ✅ via invite or share link | ✅ | ✅ | ❌ |
| `locked` | ❌ | ❌ | ❌ | ✅ |
| `drawn` | ❌ | Removing a guest: ✅ ([the Santa takes over](#dropping-out-after-the-draw)) | ❌ | ❌ (unless cancelled) |

- **Locking** requires that nobody is `pending`: approve or remove them first.
- **Co-hosts** can still be added or removed (role changes) while locked or drawn.
- **There's no redraw**, except after [a cancelled draw](#dropping-out-after-the-draw), when the party starts over. Someone dropping out is handled by the Santa taking over; anything else, the platform owner fixes by hand.

## Joining a party

### Email invite (`/i/<token>`)

- An owner enters email addresses; each gets a unique invite link (expires; can be revoked).
- An invite works only for **the address it was sent to**. Someone logged in with a different email sees "this invite was for x".
- Accepting makes you an **approved** member straight away, since the owner chose your address. A co-host invite makes you an approved owner.
- At most one live invite per email per party. Invites expire after **14 days**; "Resend" sends a new link with a new expiry (the old link stops working). Inviting an address whose invite has expired renews it.
- Accepting also works for someone who **left or was removed**: they're back as an approved member, in the draw. A pending member who accepts is approved; an approved guest who accepts a co-host invite becomes a co-host (an invite never demotes anyone).
- Current members (approved or pending) aren't sent invites.

### Share link (`/p/<token>`)

- An owner can generate one share link per party to post in group chats. Regenerating it cancels the old link; it can also be turned off.
- Anyone with the link can sign up and request to join while the party is **open**. They become **pending** until an owner approves them.
- Once the party is locked, the link stops working, both for joining and for creating new accounts.

### Organiser invite (`/o/<token>`)

- Only the platform owner can send these, from **Platform → Organisers** (`/platform/organisers`). Accepting grants the `organiser` platform role.
- Like an email invite: the link works only for **the address it was sent to**, for **14 days**, one live invite per address, and "Resend" sends a new link (the old one stops working). It can be cancelled.
- It lets that address create an account; the landing page asks them to log in or sign up first, then accept.
- Nobody who can already create parties (an organiser, or the platform owner) is sent one. Accepting never changes the platform owner's role.

### Removing an organiser

- The platform owner can take the role away (confirmed first). The person goes back to `user`: they **can't create new parties**, but stay a host of the parties they already run, which carry on unchanged. It takes effect on their next page load.

### Who may create an account at all

Only:

1. the platform owner's address, or
2. someone who arrived through an **open** party's share link, or
3. someone with a **live** invite (party or organiser) to **that exact email**.

Everyone else sees the normal "enter your code" screen but never receives a code. The exception: someone who opened an invite and then typed (or used Google with) a different address is told which address the invite is for, and that to use another one they should ask for an invite to it. See [auth.md](auth.md#one-email-box).

## Membership

| Status | Meaning |
|---|---|
| `pending` | Joined through the share link; waiting for an owner |
| `approved` | In the party |
| `removed` | Taken out by an owner, or left; kept for history (rows aren't deleted) |

- **`participates`** (default on): an approved member can be left out of the draw, e.g. a host who's organising but not playing.
- Owners are always `approved`. To remove an owner, demote them to guest first. The last owner can't be demoted.
- **Members can leave a party themselves** while it's open (a pending member withdraws their request). An owner who leaves steps down at the same time; the last owner can't leave. Once locked, a host has to unlock first; after the draw they can leave too: see [Dropping out after the draw](#dropping-out-after-the-draw).
- **A removed member can't rejoin through the share link**: being removed, declined or leaving isn't undone by clicking the link again. A host who changes their mind can invite them (step 5).

## The draw

- Only approved members with `participates = true` are included.
- **Hosts lock the party first** (nobody may be pending), then draw. They can unlock until the draw, never after.
- **Minimum participants: 3** (`MIN_DRAW_PARTICIPANTS`): with 2, each would know who drew them.
- The shuffle uses `crypto.getRandomValues` (Fisher–Yates), then each person gives to the next in the shuffled order and the last gives to the first. That guarantees one single loop and nobody drawing themselves.
- **Nobody draws someone they're excluded from** (see [Who can't draw whom](#who-cant-draw-whom)). If the exclusions leave no way to draw everyone, the draw is refused and nothing changes.
- All assignments and the status change to `drawn` are written in one `db.batch()` (a single transaction).
- Drawing twice (a double-click, two co-hosts at once) draws once: the second sees the result.
- After the draw, every participant gets an email from the party saying names are drawn, with a link to their reveal page. The **recipient's name isn't in the email**.
- Each participant sees their recipient on **their own reveal page** (`/parties/:id/recipient`), linked from the party page, with the budget and swap date. Someone left out of the draw is told so.

### Who can't draw whom

- **Hosts** mark pairs of people who mustn't draw each other, like a couple, on the party's **Who can't draw whom** page. A pair works **both ways**.
- Only while the party is **open**; locked or drawn, the list is read-only.
- **Hosts only:** guests never see exclusions, theirs or anyone's. Knowing who someone can't draw narrows down who drew you.
- Pairs with someone who has left stay stored but play no part; they apply again if that person comes back. Deleting an account removes its pairs.

### Dropping out after the draw

Applies to leaving, removal of a guest by a host (confirmed on a page first) and deleting an account.

- **The Santa takes over:** whoever drew the person who drops out gets that person's recipient instead, so the loop stays whole and nobody else's pairing changes. That Santa gets an email (a link only) saying they have a new recipient. They can work out one pairing (whom the leaver was buying for); nobody else learns anything.
- **If that pair is excluded, the loop is repaired:** one more person is moved into the gap, so three people get a new recipient (the fewest that keeps one loop), each emailed a link. The person moved is picked at random among those who fit.
- **If no such repair exists, the draw is cancelled**, as below. Everyone is emailed that it couldn't be fixed without starting over (not why: guests don't know about exclusions).
- **If only 2 would be left, the draw is cancelled:** all assignments are deleted, the party goes back to **open**, and everyone still in it gets an email. With 2, each would know who has them. The hosts can add people, lock and draw again.
- Someone who wasn't in the draw (left out by a host) just leaves; the draw doesn't change.
- Two people dropping out at the same moment end the same way as one after the other: the database refuses a change based on a stale picture, and the app works it out again.

## Party emails

- Invites and draw emails come from the party: `"<party name>" <email_name@santa.ahadchowdhury.com>`. Owners pick `email_name` when they create or edit the party; left blank, it's made from the party name ("Family Christmas 2026!" → `family-christmas-2026`).
- `email_name`: lowercase letters, digits and single hyphens, up to 40 characters. Mailbox names like `postmaster`, `admin` or `noreply`, and the app's own sender name, are refused.
- Two parties may use the same `email_name`; the display name tells them apart.
- Login codes and magic links always come from the app's own sender.

## Deleting an account

Anyone but the platform owner can delete their own account from **Your account**, after typing `DELETE` and with a login from the last day. The confirmation lists what will happen:

- **Parties they created are deleted, for everyone in them**, and so are parties where they're the only host (nobody would be left to run them).
- They're **removed from every other party**. In a locked party they drop out of the draw; in a drawn one, the assignments to and from them go too, and [the Santa who drew them takes over](#dropping-out-after-the-draw) (or the draw is cancelled if only 2 would be left).
- Invites they sent in parties that carry on pass to another host, so the links still work. "Approved by" and "drawn by" references to them are cleared.
- Their sessions, linked Google account and the invites they accepted are deleted.

There's no undo and no merging. To combine two accounts, delete one and keep using the other.

## Privacy rules

These are hard rules; see [AGENTS.md](../AGENTS.md#hard-rules-ask-before-breaking-any).

- A participant sees **only their own recipient**, on their reveal page, after logging in. `get-my-recipient.ts` is the only code that shows an assignment, and it reads the one row where `giver_id` is the current user. Only `application/drop-out.ts` reads others, to repair the loop after someone leaves, and never shows or logs them.
- **No screen shows the full list of pairings**, not to owners, co-hosts or the platform owner. Owners see who's joined, who's approved, and whether the draw is done.
- The platform owner's overview (`/platform`) shows every party with its status, its hosts' names and email addresses, and member counts. Guests are only counted, never named; there are no pairings and no exclusions. It links only to parties the platform owner is in: a party page still opens for its members only.
- Reading pairings means querying D1 directly. That's deliberate, and as the operator you're trusted not to.
- Never put other members' email addresses on a guest-facing page; show names.
