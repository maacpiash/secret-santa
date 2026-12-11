// The invited person accepts: they become an organiser and can create parties. The account must
// already exist (the landing page sends new people through sign-up first, which this invite allows).
import { and, eq, exists, gt, isNull } from 'drizzle-orm'
import { isExpired } from '../../domain/invite-expiry'
import type { Actor, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'
import { findOrganiserInviteByToken } from './find-organiser-invite'

export type AcceptOrganiserInviteError = 'invalid_invite' | 'expired' | 'wrong_email'

export async function acceptOrganiserInvite(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	token: string
): Promise<Result<null, AcceptOrganiserInviteError>> {
	const invite = await findOrganiserInviteByToken(db, token)
	if (!invite || invite.revokedAt) return { ok: false, error: 'invalid_invite' }
	if (invite.acceptedAt) {
		// Accepting twice (double-click, back button) is fine; someone else's used invite isn't.
		return invite.acceptedBy === actor.id ? { ok: true, value: null } : { ok: false, error: 'invalid_invite' }
	}
	const at = now()
	if (isExpired(invite.expiresAt, at)) return { ok: false, error: 'expired' }

	// The account's own address, from the database: an invite works only for the address it was sent to.
	const me = await db.select({ email: user.email }).from(user).where(eq(user.id, actor.id)).get()
	if (me?.email !== invite.email) return { ok: false, error: 'wrong_email' }

	// One batch (a transaction), both statements guarded on the invite still being live at that
	// instant, so a cancel or resend landing at the same time wins cleanly. The role changes only
	// from 'user': accepting never demotes the platform owner, and an organiser stays one.
	const live = and(
		eq(invites.id, invite.id),
		isNull(invites.acceptedAt),
		isNull(invites.revokedAt),
		gt(invites.expiresAt, at)
	)
	const [, accepted] = await db.batch([
		db
			.update(user)
			.set({ role: 'organiser', updatedAt: at })
			.where(
				and(
					eq(user.id, actor.id),
					eq(user.role, 'user'),
					exists(db.select({ id: invites.id }).from(invites).where(live))
				)
			),
		db.update(invites).set({ acceptedAt: at, acceptedBy: actor.id }).where(live).returning({ id: invites.id }),
	])
	if (accepted.length > 0) return { ok: true, value: null }

	// Lost a race: accepted in another tab is fine; cancelled, resent or expired isn't.
	const latest = await db
		.select({ acceptedBy: invites.acceptedBy })
		.from(invites)
		.where(eq(invites.id, invite.id))
		.get()
	return latest?.acceptedBy === actor.id ? { ok: true, value: null } : { ok: false, error: 'invalid_invite' }
}
