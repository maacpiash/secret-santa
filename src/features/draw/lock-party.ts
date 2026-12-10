// Owners lock a party to get it ready for the draw: nobody can join, leave or change who's in the
// draw while it's locked (the database triggers hold that). One guarded statement, so a lock and
// a join or approval racing each other can't both win. Refused while anyone is pending.
import { and, eq, notExists } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { partyStatus } from './party-status'

export type LockPartyError = PartyAccessError | 'has_pending' | 'party_drawn'

/** `changed` is false when it was already locked (e.g. a double-click): nothing to log. */
export async function lockParty(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  actor: Actor,
  partyId: PartyId,
): Promise<Result<{ changed: boolean }, LockPartyError>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access

  const pending = db
    .select({ userId: partyMembers.userId })
    .from(partyMembers)
    .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.status, 'pending')))
  const locked = await db
    .update(parties)
    .set({ status: 'locked', lockedAt: now() })
    .where(and(eq(parties.id, partyId), eq(parties.status, 'open'), notExists(pending)))
    .returning({ id: parties.id })
  if (locked.length > 0) return { ok: true, value: { changed: true } }

  // Nothing changed: work out why, for the message. The write above was already race-safe.
  switch (await partyStatus(db, partyId)) {
    case 'locked':
      return { ok: true, value: { changed: false } }
    case 'drawn':
      return { ok: false, error: 'party_drawn' }
    case 'open':
      return { ok: false, error: 'has_pending' }
    default:
      return { ok: false, error: 'party_not_found' }
  }
}
