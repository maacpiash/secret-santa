// Owners approve someone who asked to join through the share link. Party must be open.
import { and, eq, exists } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result, UserId } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { partyMembers } from '../../infrastructure/data/schema'
import { findMember, partyIsOpen } from './find-member'

export type MemberActionInput = { partyId: PartyId; userId: UserId }

export async function approveMember(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  actor: Actor,
  { partyId, userId }: MemberActionInput,
): Promise<Result<null, PartyAccessError | 'member_not_found' | 'party_not_open' | 'not_pending'>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access

  const updated = await db
    .update(partyMembers)
    .set({ status: 'approved', approvedAt: now(), approvedBy: actor.id })
    .where(
      and(
        eq(partyMembers.partyId, partyId),
        eq(partyMembers.userId, userId),
        eq(partyMembers.status, 'pending'),
        exists(partyIsOpen(db, partyId)),
      ),
    )
    .returning({ userId: partyMembers.userId })
  if (updated.length > 0) return { ok: true, value: null }

  const member = await findMember(db, partyId, userId)
  if (!member || member.status === 'removed') return { ok: false, error: 'member_not_found' }
  if (member.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }
  return { ok: false, error: 'not_pending' }
}
