// Owners unlock a locked party to change who's in it. Allowed until the draw, never after.
import { and, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'
import { partyStatus } from './party-status'

export type UnlockPartyError = PartyAccessError | 'party_drawn'

/** `changed` is false when it was already open: nothing to log. */
export async function unlockParty({ db }: { db: Db }, actor: Actor, partyId: PartyId): Promise<Result<{ changed: boolean }, UnlockPartyError>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access

  // Guarded on 'locked', so an unlock racing the draw can't reopen a drawn party.
  const unlocked = await db
    .update(parties)
    .set({ status: 'open', lockedAt: null })
    .where(and(eq(parties.id, partyId), eq(parties.status, 'locked')))
    .returning({ id: parties.id })
  if (unlocked.length > 0) return { ok: true, value: { changed: true } }

  switch (await partyStatus(db, partyId)) {
    case 'open':
      return { ok: true, value: { changed: false } }
    case 'drawn':
      return { ok: false, error: 'party_drawn' }
    default:
      return { ok: false, error: 'party_not_found' }
  }
}
