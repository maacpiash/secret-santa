// Owners edit a party's name, budget and swap date until the draw. Locked parties can still be
// edited: these details don't change who's in the draw.
import { and, eq, ne } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'
import type { PartyDetails } from './party-details'

export async function updateParty(
  { db }: { db: Db },
  actor: Actor,
  input: { partyId: PartyId; details: PartyDetails },
): Promise<Result<null, PartyAccessError | 'party_drawn'>> {
  const access = await requirePartyRole(db, input.partyId, actor.id, 'owner')
  if (!access.ok) return access

  // Guarded on status, so a draw that lands between the check and the write still wins.
  const updated = await db
    .update(parties)
    .set(input.details)
    .where(and(eq(parties.id, input.partyId), ne(parties.status, 'drawn')))
    .returning({ id: parties.id })
  return updated.length > 0 ? { ok: true, value: null } : { ok: false, error: 'party_drawn' }
}
