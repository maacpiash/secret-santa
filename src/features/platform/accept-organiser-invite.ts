/*
 * Secret Santa: a web app for running Secret Santa gift swaps, with private draws.
 * Copyright (C) 2026  Mohammad Abdul Ahad Chowdhury
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */
// The invited person accepts: they become an organiser and can create parties. The account must
// already exist (the landing page sends new people through sign-up first, which this invite allows).
import { and, eq } from 'drizzle-orm'
import { acceptGuard, checkAccept, type AcceptRefusal } from '../../application/invites'
import type { Actor, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'
import { findOrganiserInviteByToken } from './find-organiser-invite'

export type AcceptOrganiserInviteError = AcceptRefusal

export async function acceptOrganiserInvite(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	token: string
): Promise<Result<null, AcceptOrganiserInviteError>> {
	const invite = await findOrganiserInviteByToken(db, token)
	if (!invite) return { ok: false, error: 'invalid_invite' }
	const at = now()
	const check = await checkAccept(db, invite, actor.id, at)
	if (check === 'already') return { ok: true, value: null }
	if (check !== 'accept') return { ok: false, error: check }

	// One batch (a transaction), both statements guarded on the invite still being live at that
	// instant, so a revoke or resend landing at the same time wins cleanly. The role changes only
	// from 'user': accepting never demotes the platform owner, and an organiser stays one.
	const { stillLive, markAccepted } = acceptGuard(db, invite.id, actor.id, at)
	const [, accepted] = await db.batch([
		db
			.update(user)
			.set({ role: 'organiser', updatedAt: at })
			.where(and(eq(user.id, actor.id), eq(user.role, 'user'), stillLive)),
		markAccepted,
	])
	if (accepted.length > 0) return { ok: true, value: null }

	// Lost a race: accepted in another tab is fine; revoked, resent or expired isn't.
	const latest = await db
		.select({ acceptedBy: invites.acceptedBy })
		.from(invites)
		.where(eq(invites.id, invite.id))
		.get()
	return latest?.acceptedBy === actor.id ? { ok: true, value: null } : { ok: false, error: 'invalid_invite' }
}
