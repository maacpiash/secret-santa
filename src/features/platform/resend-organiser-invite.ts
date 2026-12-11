// The platform owner sends an organiser invite again, with a fresh link and expiry. Only the old
// link's hash is kept, so the same link can't be sent again; replacing the hash also kills it.
import { and, eq, isNull } from 'drizzle-orm'
import { inviteExpiresAt } from '../../domain/invite-expiry'
import { isPlatformOwner, type Actor, type InviteId, type Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import { invites } from '../../infrastructure/data/schema'
import { randomToken, sha256Hex } from '../../infrastructure/security/tokens'
import type { OrganiserInviteDeps } from './invite-organiser'
import { organiserInviteEmail } from './organiser-invite-email'

export async function resendOrganiserInvite(
	{ db, mailer, baseUrl, now = () => new Date(), newToken = randomToken }: OrganiserInviteDeps,
	actor: Actor,
	inviteId: InviteId
): Promise<Result<null, 'forbidden' | 'invite_not_found'>> {
	if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

	const token = newToken()
	const expiresAt = inviteExpiresAt(now())
	const [updated] = await db
		.update(invites)
		.set({ tokenHash: await sha256Hex(token), expiresAt, invitedBy: actor.id })
		.where(
			and(
				eq(invites.id, inviteId),
				eq(invites.kind, 'organiser'),
				isNull(invites.acceptedAt),
				isNull(invites.revokedAt)
			)
		)
		.returning({ email: invites.email })
	if (!updated) return { ok: false, error: 'invite_not_found' }

	const me = await db.select({ name: user.name }).from(user).where(eq(user.id, actor.id)).get()
	await mailer.send(organiserInviteEmail(updated.email, { baseUrl, token, inviterName: me!.name, expiresAt }))
	return { ok: true, value: null }
}
