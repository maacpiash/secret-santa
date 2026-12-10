// What the "Remove this person?" confirmation page shows after the draw (before it, removing is a
// plain button on the party page).
import { and, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyStatus, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import type { MemberActionInput } from './approve-member'

export type RemovePreview = { partyName: string; partyStatus: PartyStatus; memberName: string }

export async function previewRemove(
  { db }: { db: Db },
  actor: Actor,
  { partyId, userId }: MemberActionInput,
): Promise<Result<RemovePreview, PartyAccessError | 'member_not_found' | 'member_is_owner'>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access
  const row = await db
    .select({ partyName: parties.name, partyStatus: parties.status, memberName: user.name, role: partyMembers.role, status: partyMembers.status })
    .from(partyMembers)
    .innerJoin(parties, eq(parties.id, partyMembers.partyId))
    .innerJoin(user, eq(user.id, partyMembers.userId))
    .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))
    .get()
  if (!row || row.status === 'removed') return { ok: false, error: 'member_not_found' }
  if (row.role === 'owner') return { ok: false, error: 'member_is_owner' }
  return { ok: true, value: { partyName: row.partyName, partyStatus: row.partyStatus, memberName: row.memberName } }
}
