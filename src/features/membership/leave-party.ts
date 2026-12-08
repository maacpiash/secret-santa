// Members leave a party themselves while it's open: pending members withdraw their request,
// guests leave, and owners step down and leave in the same statement. The `last_owner` trigger
// stops the last owner leaving. After the lock, leaving would change the draw, so a host must
// unlock first (and after the draw it's a manual fix: see product-rules.md).
import { and, eq, exists, inArray } from 'drizzle-orm'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { partyMembers } from '../../infrastructure/data/schema'
import { findMember, partyIsOpen } from './find-member'

export type LeavePartyError = 'party_not_found' | 'party_not_open' | 'last_owner'

export async function leaveParty(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  actor: Actor,
  partyId: PartyId,
): Promise<Result<null, LeavePartyError>> {
  let updated: unknown[]
  try {
    updated = await db
      .update(partyMembers)
      // role → guest: owners must be approved (CHECK), so an owner leaving steps down too.
      .set({ status: 'removed', role: 'guest', removedAt: now() })
      .where(
        and(
          eq(partyMembers.partyId, partyId),
          eq(partyMembers.userId, actor.id),
          inArray(partyMembers.status, ['pending', 'approved']),
          exists(partyIsOpen(db, partyId)),
        ),
      )
      .returning({ userId: partyMembers.userId })
  } catch (err) {
    if (hasDbErrorCode(err, 'last_owner')) return { ok: false, error: 'last_owner' }
    throw err
  }
  if (updated.length > 0) return { ok: true, value: null }

  const member = await findMember(db, partyId, actor.id)
  if (!member || member.status === 'removed') return { ok: false, error: 'party_not_found' }
  return { ok: false, error: 'party_not_open' }
}
