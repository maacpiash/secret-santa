// Admins and organisers create parties. The creator becomes the first owner in the same batch,
// so a party never exists without an owner.
import { canCreateParties, newPartyId, type Actor, type PartyId, type Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import type { PartyDetails } from './party-details'

export type CreatePartyDeps = { db: Db; now?: () => Date }

export async function createParty(
  { db, now = () => new Date() }: CreatePartyDeps,
  actor: Actor,
  input: PartyDetails,
): Promise<Result<{ partyId: PartyId }, 'forbidden'>> {
  if (!canCreateParties(actor.role)) return { ok: false, error: 'forbidden' }

  const partyId = newPartyId()
  const at = now()
  await db.batch([
    db.insert(parties).values({ id: partyId, ...input, createdBy: actor.id, createdAt: at }),
    db.insert(partyMembers).values({
      partyId,
      userId: actor.id,
      role: 'owner',
      status: 'approved',
      source: 'creator',
      joinedAt: at,
      approvedAt: at,
      approvedBy: actor.id,
    }),
  ])
  return { ok: true, value: { partyId } }
}
