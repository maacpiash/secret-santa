// Owners edit a party's details. Before the draw, all of them: name, email name, budget and swap
// date (locked parties too: these don't change who's in the draw). From the draw on, only the
// budget and swap date: the reveal page reads them each time, so everyone sees the new ones,
// while the name and the address party emails come from stay as the draw email had them.
import { and, eq, ne } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'
import type { GiftDetails, PartyDetails } from './party-details'

export async function updateParty(
  { db }: { db: Db },
  actor: Actor,
  /** All the details (refused once drawn), or only the gift details (any status). */
  input: { partyId: PartyId; details: PartyDetails | GiftDetails },
): Promise<Result<null, PartyAccessError | 'party_drawn'>> {
  const access = await requirePartyRole(db, input.partyId, actor.id, 'owner')
  if (!access.ok) return access

  const all = 'name' in input.details
  // Guarded on status, so a draw that lands between the check and the write still wins.
  const updated = await db
    .update(parties)
    .set(input.details)
    .where(all ? and(eq(parties.id, input.partyId), ne(parties.status, 'drawn')) : eq(parties.id, input.partyId))
    .returning({ id: parties.id })
  if (updated.length > 0) return { ok: true, value: null }
  return { ok: false, error: all ? 'party_drawn' : 'party_not_found' }
}
