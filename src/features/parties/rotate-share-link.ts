// Owners create (or replace) the party's share link. Only the hash is stored, so the raw token
// is returned exactly once for the page to show; replacing the hash kills the old link.
import { and, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'
import { randomToken, sha256Hex } from '../../infrastructure/security/tokens'

export type RotateShareLinkDeps = { db: Db; newToken?: () => string }

export async function rotateShareLink(
  { db, newToken = randomToken }: RotateShareLinkDeps,
  actor: Actor,
  partyId: PartyId,
): Promise<Result<{ token: string }, PartyAccessError | 'party_not_open'>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access

  // A link to a locked party would only ever say "this party is closed", so only open parties get one.
  const token = newToken()
  const updated = await db
    .update(parties)
    .set({ joinTokenHash: await sha256Hex(token) })
    .where(and(eq(parties.id, partyId), eq(parties.status, 'open')))
    .returning({ id: parties.id })
  return updated.length > 0 ? { ok: true, value: { token } } : { ok: false, error: 'party_not_open' }
}
