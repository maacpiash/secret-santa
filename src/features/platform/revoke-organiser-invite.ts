// The platform owner cancels an organiser invite that hasn't been used. Its link stops working.
import { and, eq, isNull } from 'drizzle-orm'
import { isPlatformOwner, type Actor, type InviteId, type Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'

export async function revokeOrganiserInvite(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	inviteId: InviteId
): Promise<Result<null, 'forbidden' | 'invite_not_found'>> {
	if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

	const updated = await db
		.update(invites)
		.set({ revokedAt: now() })
		.where(
			and(
				eq(invites.id, inviteId),
				eq(invites.kind, 'organiser'),
				isNull(invites.acceptedAt),
				isNull(invites.revokedAt)
			)
		)
		.returning({ id: invites.id })
	return updated.length > 0 ? { ok: true, value: null } : { ok: false, error: 'invite_not_found' }
}
