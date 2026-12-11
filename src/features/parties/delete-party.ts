// A host deletes the party, for everyone in it, at any stage: its members, invites, exclusions,
// party messages and any draw go with it (they cascade). Nobody is emailed, as when deleting an
// account takes a party with it; a link from an old email then says the party doesn't exist.
import { and, eq, inArray } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export async function deleteParty({ db }: { db: Db }, actor: Actor, partyId: PartyId): Promise<Result<null, PartyAccessError>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access

  // Guarded: deletes only while they're still a host (not demoted since the check above).
  const deleted = await db
    .delete(parties)
    .where(
      and(
        eq(parties.id, partyId),
        inArray(
          parties.id,
          db
            .select({ id: partyMembers.partyId })
            .from(partyMembers)
            .where(and(eq(partyMembers.userId, actor.id), eq(partyMembers.role, 'owner'), eq(partyMembers.status, 'approved'))),
        ),
      ),
    )
    .returning({ id: parties.id })
  return deleted.length > 0 ? { ok: true, value: null } : { ok: false, error: 'party_not_found' } // gone already, or they stopped being a host
}
