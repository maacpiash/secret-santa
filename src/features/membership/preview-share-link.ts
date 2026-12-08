// What the share-link landing page shows. Works for logged-out visitors too (viewer = null).
import { and, eq } from 'drizzle-orm'
import type { Actor, MemberStatus, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

export type ShareLinkPreview = { partyId: PartyId; name: string; membership: MemberStatus | null }

export async function previewShareLink(
  { db }: { db: Db },
  viewer: Actor | null,
  token: string,
): Promise<Result<ShareLinkPreview, 'invalid_link' | 'party_not_open'>> {
  const party = await db
    .select({ id: parties.id, name: parties.name, status: parties.status })
    .from(parties)
    .where(eq(parties.joinTokenHash, await sha256Hex(token)))
    .get()
  if (!party) return { ok: false, error: 'invalid_link' }

  const member = viewer
    ? await db
        .select({ status: partyMembers.status })
        .from(partyMembers)
        .where(and(eq(partyMembers.partyId, party.id), eq(partyMembers.userId, viewer.id)))
        .get()
    : undefined

  // Existing members are sent to the party page whatever its status, so check membership first.
  const membership = member?.status ?? null
  if (party.status !== 'open' && (membership === null || membership === 'removed')) return { ok: false, error: 'party_not_open' }
  return { ok: true, value: { partyId: party.id, name: party.name, membership } }
}
