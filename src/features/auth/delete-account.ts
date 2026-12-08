// Deleting your own account, and what it takes with it:
// - parties you created, and parties where you're the only host (nobody would be left to run them),
//   for everyone in them;
// - your place in every other party (and, after a draw, the assignments to and from you);
// - your sessions and linked Google account (they cascade from `user`).
// Elsewhere, references to you are cleared: invites you sent pass to another host of that party,
// and "approved by" / "drawn by" become empty.
import { and, eq, inArray, ne, notExists, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import type { Actor, PartyId, PartyStatus, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites, parties, partyMembers } from '../../infrastructure/data/schema'

export type DeleteAccountError = 'platform_owner'

type PartyRef = { id: PartyId; name: string }
export type DeleteAccountPreview = {
  /** Deleted for everyone. */
  partiesDeleted: PartyRef[]
  /** You're removed from these; they carry on. */
  partiesLeft: (PartyRef & { status: PartyStatus })[]
}

/** The parties that go with the account: created by it, or with it as the only approved host. */
function goesWithAccount(db: Db, actor: Actor): SQL {
  const mine = alias(partyMembers, 'mine')
  const other = alias(partyMembers, 'other_host')
  return or(
    eq(parties.createdBy, actor.id),
    and(
      inArray(
        parties.id,
        db
          .select({ id: mine.partyId })
          .from(mine)
          .where(and(eq(mine.userId, actor.id), eq(mine.role, 'owner'), eq(mine.status, 'approved'))),
      ),
      notExists(
        db
          .select({ one: sql`1` })
          .from(other)
          .where(and(eq(other.partyId, parties.id), ne(other.userId, actor.id), eq(other.role, 'owner'), eq(other.status, 'approved'))),
      ),
    ),
  )!
}

/** What deleting would do, for the confirmation. */
export async function previewDeleteAccount({ db }: { db: Db }, actor: Actor): Promise<DeleteAccountPreview> {
  const goes = goesWithAccount(db, actor)
  const rows = await db
    .select({ id: parties.id, name: parties.name, status: parties.status, goes: sql<number>`${goes}` })
    .from(partyMembers)
    .innerJoin(parties, eq(parties.id, partyMembers.partyId))
    .where(and(eq(partyMembers.userId, actor.id), ne(partyMembers.status, 'removed')))
    .orderBy(parties.name)
    .all()
  return {
    partiesDeleted: rows.filter((r) => r.goes).map(({ id, name }) => ({ id, name })),
    partiesLeft: rows.filter((r) => !r.goes).map(({ id, name, status }) => ({ id, name, status })),
  }
}

export async function deleteAccount({ db }: { db: Db }, actor: Actor): Promise<Result<void, DeleteAccountError>> {
  // The platform owner's account anchors organiser invites and the platform itself.
  if (actor.role === 'admin') return { ok: false, error: 'platform_owner' }

  const me = actor.id
  const otherHost = alias(partyMembers, 'other_host')
  // One batch (a transaction), in foreign-key order. Each statement works from what's in the
  // database at that moment, so nothing can slip in between a check and a write.
  await db.batch([
    // Cascades to their members, invites and assignments.
    db.delete(parties).where(goesWithAccount(db, actor)),
    // Invites I sent in parties that carry on: hand them to another host, so they still work.
    // Every such party has one (else it went above); if not, NOT NULL fails and nothing happens.
    db
      .update(invites)
      .set({
        invitedBy: sql`(${db
          .select({ id: otherHost.userId })
          .from(otherHost)
          .where(
            and(
              eq(otherHost.partyId, invites.partyId),
              ne(otherHost.userId, me),
              eq(otherHost.role, 'owner'),
              eq(otherHost.status, 'approved'),
            ),
          )
          .orderBy(otherHost.joinedAt)
          .limit(1)})`,
      })
      .where(eq(invites.invitedBy, me)),
    db.update(parties).set({ drawnBy: null }).where(eq(parties.drawnBy, me)),
    db.update(partyMembers).set({ approvedBy: null }).where(eq(partyMembers.approvedBy, me)),
    // My memberships elsewhere (cascades to assignments to and from me).
    db.delete(partyMembers).where(eq(partyMembers.userId, me)),
    // Invites I accepted: spent, and they hold my address.
    db.delete(invites).where(eq(invites.acceptedBy, me)),
    // Sessions and linked accounts cascade.
    db.delete(user).where(eq(user.id, me)),
  ])
  return { ok: true, value: undefined }
}
