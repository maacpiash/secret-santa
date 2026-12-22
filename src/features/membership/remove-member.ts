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
// Owners remove a guest, or decline someone pending, while the party is open, or remove a guest
// after the draw, when the Santa takes over their recipient (application/drop-out.ts). Not while
// locked. The row is kept (status 'removed') for history; owners must be demoted to guest first.
import { and, eq, inArray } from 'drizzle-orm'
import { dropOut, type DropOutDeps, type DropOutOutcome } from '../../application/drop-out'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, Result } from '../../domain/types'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { partyMembers } from '../../infrastructure/data/schema'
import type { MemberActionInput } from './approve-member'
import { findMember } from './find-member'

export type RemoveMemberError = PartyAccessError | 'member_not_found' | 'party_not_open' | 'member_is_owner'

export async function removeMember(
	deps: DropOutDeps,
	actor: Actor,
	{ partyId, userId }: MemberActionInput
): Promise<Result<{ dropOut: DropOutOutcome }, RemoveMemberError>> {
	const { db } = deps
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const result = await dropOut<RemoveMemberError>(
		deps,
		userId,
		async () => {
			const member = await findMember(db, partyId, userId)
			if (!member || member.status === 'removed') return { refuse: 'member_not_found' }
			if (member.partyStatus === 'locked') return { refuse: 'party_not_open' }
			if (member.role === 'owner') return { refuse: 'member_is_owner' }
			return {
				partyIds: [partyId],
				statements: at => ({
					// No role or party-status guard in WHERE: if they were made a host in the meantime, the
					// "owners are approved" CHECK fails; if the party was locked, or the plan went stale, a
					// trigger does. Either way the whole batch, draw changes included, is undone.
					remove: [
						db
							.update(partyMembers)
							.set({ status: 'removed', removedAt: at })
							.where(
								and(
									eq(partyMembers.partyId, partyId),
									eq(partyMembers.userId, userId),
									inArray(partyMembers.status, ['pending', 'approved'])
								)
							),
					],
				}),
			}
		},
		// Made a host in the meantime: look again, and the checks above say so.
		err => (hasDbErrorCode(err, 'party_members_owner_ck') ? 'retry' : undefined)
	)
	if (result.ok) return { ok: true, value: { dropOut: result.value[0] } }
	return { ok: false, error: result.error === 'gave_up' ? 'party_not_open' : result.error }
}
