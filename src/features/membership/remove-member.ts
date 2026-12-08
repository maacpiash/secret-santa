// Owners remove a guest, or decline someone pending. Party must be open. The row is kept
// (status 'removed') for history; owners must be demoted to guest first.
import { and, eq, exists, inArray } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { partyMembers } from '../../infrastructure/data/schema'
import type { MemberActionInput } from './approve-member'
import { findMember, partyIsOpen } from './find-member'

export async function removeMember(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  actor: Actor,
  { partyId, userId }: MemberActionInput,
): Promise<Result<null, PartyAccessError | 'member_not_found' | 'party_not_open' | 'member_is_owner'>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access

  const updated = await db
    .update(partyMembers)
    .set({ status: 'removed', removedAt: now() })
    .where(
      and(
        eq(partyMembers.partyId, partyId),
        eq(partyMembers.userId, userId),
        eq(partyMembers.role, 'guest'),
        inArray(partyMembers.status, ['pending', 'approved']),
        exists(partyIsOpen(db, partyId)),
      ),
    )
    .returning({ userId: partyMembers.userId })
  if (updated.length > 0) return { ok: true, value: null }

  const member = await findMember(db, partyId, userId)
  if (!member || member.status === 'removed') return { ok: false, error: 'member_not_found' }
  if (member.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }
  return { ok: false, error: 'member_is_owner' }
}
