// Owners cancel an invite that hasn't been used. Allowed in any party status.
import { and, eq, isNull } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, InviteId, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'

export async function revokeInvite(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	{ partyId, inviteId }: { partyId: PartyId; inviteId: InviteId }
): Promise<Result<null, PartyAccessError | 'invite_not_found'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const updated = await db
		.update(invites)
		.set({ revokedAt: now() })
		.where(
			and(
				eq(invites.id, inviteId),
				eq(invites.partyId, partyId),
				isNull(invites.acceptedAt),
				isNull(invites.revokedAt)
			)
		)
		.returning({ id: invites.id })
	return updated.length > 0 ? { ok: true, value: null } : { ok: false, error: 'invite_not_found' }
}
