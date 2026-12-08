// Owners turn the share link off. Allowed in any status: switching it off is always safe.
import { eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'

export async function disableShareLink(
  { db }: { db: Db },
  actor: Actor,
  partyId: PartyId,
): Promise<Result<null, PartyAccessError>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access

  await db.update(parties).set({ joinTokenHash: null }).where(eq(parties.id, partyId))
  return { ok: true, value: null }
}
