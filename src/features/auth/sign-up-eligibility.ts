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
// Who may create a new account: only someone who arrived through an open party's share link,
// or a live invite sent to that exact email. (The platform owner is handled in create-auth.)
import { and, eq } from 'drizzle-orm'
import { liveInviteAddress } from '../../application/invites'
import type { JoinContext } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

export async function isEligibleToSignUp(
	db: Db,
	email: string,
	join: JoinContext | null,
	now = new Date()
): Promise<boolean> {
	if (!join) return false

	if (join.kind === 'link') {
		const party = await db
			.select({ id: parties.id })
			.from(parties)
			.where(and(eq(parties.joinTokenHash, await sha256Hex(join.token)), eq(parties.status, 'open')))
			.get()
		return party !== undefined
	}

	return (await invitedAddress(db, join, now)) === email // invites only work for the address they were sent to
}

/**
 * The address an invite in the join cookie was sent to, while it can still be used to sign up.
 * Null otherwise, or when the cookie holds a share link.
 */
export async function invitedAddress(db: Db, join: JoinContext | null, now = new Date()): Promise<string | null> {
	return join?.kind === 'invite' ? liveInviteAddress(db, join.token, now) : null
}
