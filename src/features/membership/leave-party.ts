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
// Members leave a party themselves: pending members withdraw their request, guests leave, and
// owners step down and leave in the same statement (the `last_owner` trigger stops the last owner
// leaving). While locked, leaving would change the draw, so a host must unlock first. After the
// draw, the Santa takes over their recipient, or the draw is cancelled if too few would be left
// (application/drop-out.ts).
import { and, eq, inArray } from 'drizzle-orm'
import { dropOut, type DropOutDeps, type DropOutOutcome } from '../../application/drop-out'
import type { Actor, PartyId, Result } from '../../domain/types'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { partyMembers } from '../../infrastructure/data/schema'
import { findMember } from './find-member'

export type LeavePartyError = 'party_not_found' | 'party_not_open' | 'last_owner'

/** `dropOut`: what happened to the draw (already emailed about), for the audit log. */
export async function leaveParty(
	deps: DropOutDeps,
	actor: Actor,
	partyId: PartyId
): Promise<Result<{ dropOut: DropOutOutcome }, LeavePartyError>> {
	const { db } = deps
	const result = await dropOut<LeavePartyError>(
		deps,
		actor.id,
		async () => {
			const member = await findMember(db, partyId, actor.id)
			if (!member || member.status === 'removed') return { refuse: 'party_not_found' }
			if (member.partyStatus === 'locked') return { refuse: 'party_not_open' }
			return {
				partyIds: [partyId],
				statements: at => ({
					// role → guest: owners must be approved (CHECK), so an owner leaving steps down too.
					// No status guard here: the triggers refuse it while locked, or while they still have
					// assignments in a drawn party (a stale plan), and the whole batch is undone.
					remove: [
						db
							.update(partyMembers)
							.set({ status: 'removed', role: 'guest', removedAt: at })
							.where(
								and(
									eq(partyMembers.partyId, partyId),
									eq(partyMembers.userId, actor.id),
									inArray(partyMembers.status, ['pending', 'approved'])
								)
							),
					],
				}),
			}
		},
		err => (hasDbErrorCode(err, 'last_owner') ? 'last_owner' : undefined)
	)
	if (result.ok) return { ok: true, value: { dropOut: result.value[0] } }
	// Gave up: locked in the meantime, or others kept dropping out first.
	return { ok: false, error: result.error === 'gave_up' ? 'party_not_open' : result.error }
}
