# Secret Santa

Running Secret Santa gift swaps: organisers create parties, people join them, and the app draws who buys for whom, showing each person only their own recipient. The rules behind these terms are in [docs/product-rules.md](docs/product-rules.md).

## People

**Platform owner**:
The one account that runs the whole site and makes **Organisers**.
_Avoid_: admin, superuser

**Organiser**:
An account the **Platform owner** has allowed to create **Parties**.
_Avoid_: creator, host (that's a role in a **Party**; an organiser needn't hold it)

**Member**:
A person's place in a **Party**, as a **Host** or a **Guest**: pending until approved, and removed once they leave or are taken out.
_Avoid_: participant (that's narrower), attendee

**Host**:
A **Member** who runs a **Party**. A party can have several (the extra ones are co-hosts) and always keeps at least one.
_Avoid_: owner (easily confused with the **Platform owner**), admin, organiser

**Guest**:
A **Member** who isn't a **Host**.

**Participant**:
An approved **Member** who is in the **Draw**. Members can sit it out.
_Avoid_: member (that's broader)

## Parties

**Party**:
One gift swap, with its **Members**, budget, swap date and **Draw**. It's open (people can join), locked (ready to draw) or drawn.
_Avoid_: group, event, exchange

**Party message**:
An email the **Hosts** can reword for their **Party**, such as the invite or the draw announcement.
_Avoid_: template

## Invites and links

**Invite**:
A link emailed to one address that lets that address join a **Party** (a party invite) or become an **Organiser** (an organiser invite). It works only for that address.
_Avoid_: invitation

**Open invite**:
An **Invite** that hasn't been accepted or **Revoked**, expired or not. Each address has at most one per **Party**, and at most one organiser invite.
_Avoid_: unused invite, pending invite

**Live invite**:
An **Open invite** that hasn't expired, so its link still works.
_Avoid_: valid invite, active invite

**Resend**:
To send an **Open invite** again with a new link and a new expiry. The old link stops working.

**Revoke**:
To take back an **Open invite**, so its link stops working.
_Avoid_: cancel (that's for a **Draw**), delete

**Share link**:
A **Party**'s one link for group chats. Anyone with it can ask to join, and a **Host** approves them.
_Avoid_: join link, party link

## The draw

**Draw**:
The one secret loop of who buys for whom among a **Party**'s **Participants**.
_Avoid_: shuffle, matching

**Santa**:
The **Participant** buying a gift for someone. Everyone in the **Draw** is one person's Santa.
_Avoid_: buyer

**Recipient**:
The **Participant** a **Santa** buys for.
_Avoid_: receiver, giftee

**Pairing**:
One **Santa** and their **Recipient**. Nobody sees a pairing but their own.
_Avoid_: match

**Exclusion**:
Two **Participants** who mustn't draw each other, such as a couple.
_Avoid_: restriction, block

**Drop-out**:
Someone leaving a drawn **Party**: they leave, a **Host** removes them, or they delete their account.
_Avoid_: leaver (for the event)

**Takeover**:
The usual fix after a **Drop-out**: their **Santa** takes over their **Recipient**, and nobody else's **Pairing** changes.

**Repair**:
The fix when a **Takeover** would break an **Exclusion**: one more person moves into the gap, so three people get a new **Recipient**.

**Cancelled draw**:
What happens when a **Drop-out** would leave fewer than three in the **Draw**, or can't be **Repaired**: the draw is undone and the **Party** opens again.
_Avoid_: reset, undrawn
