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
// Owners promote an approved guest to co-host, or demote an owner to guest. Allowed in any party
// status: it changes who manages the party, not who's in the draw. The database's `last_owner`
// trigger stops the last owner being demoted, even if two owners demote each other at once.
import { and, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { partyMembers } from '../../infrastructure/data/schema'
import type { MemberActionInput } from './approve-member'
import { findMember } from './find-member'

export async function setCoHost(
	{ db }: { db: Db },
	actor: Actor,
	{ partyId, userId, coHost }: MemberActionInput & { coHost: boolean }
): Promise<Result<null, PartyAccessError | 'member_not_found' | 'not_approved' | 'last_owner'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const member = await findMember(db, partyId, userId)
	if (!member || member.status === 'removed') return { ok: false, error: 'member_not_found' }
	if (member.status !== 'approved') return { ok: false, error: 'not_approved' } // owners must be approved (CHECK)
	if (member.role === (coHost ? 'owner' : 'guest')) return { ok: true, value: null } // already so

	try {
		await db
			.update(partyMembers)
			.set({ role: coHost ? 'owner' : 'guest' })
			.where(
				and(
					eq(partyMembers.partyId, partyId),
					eq(partyMembers.userId, userId),
					eq(partyMembers.status, 'approved')
				)
			)
	} catch (err) {
		if (hasDbErrorCode(err, 'last_owner')) return { ok: false, error: 'last_owner' }
		throw err
	}
	return { ok: true, value: null }
}
