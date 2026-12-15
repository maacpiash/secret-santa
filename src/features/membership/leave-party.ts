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
import {
	DROP_OUT_ATTEMPTS,
	dropOutStatements,
	isStaleDropOut,
	notifyDropOut,
	planDropOut,
	runBatch,
	type DropOutDeps,
	type DropOutPlan,
} from '../../application/drop-out'
import type { Actor, PartyId, Result } from '../../domain/types'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { partyMembers } from '../../infrastructure/data/schema'
import { findMember } from './find-member'

export type LeavePartyError = 'party_not_found' | 'party_not_open' | 'last_owner'

/** `dropOut`: what happened to the draw (already emailed about), for the audit log. */
export async function leaveParty(
	{ db, mailer, baseUrl, now = () => new Date() }: DropOutDeps,
	actor: Actor,
	partyId: PartyId
): Promise<Result<{ dropOut: DropOutPlan }, LeavePartyError>> {
	for (let attempt = 0; attempt < DROP_OUT_ATTEMPTS; attempt++) {
		const member = await findMember(db, partyId, actor.id)
		if (!member || member.status === 'removed') return { ok: false, error: 'party_not_found' }
		if (member.partyStatus === 'locked') return { ok: false, error: 'party_not_open' }

		const at = now()
		const plan = await planDropOut(db, partyId, actor.id)
		const { before, after } = dropOutStatements(db, plan, at)
		try {
			await runBatch(db, [
				...before,
				// role → guest: owners must be approved (CHECK), so an owner leaving steps down too.
				// No status guard here: the triggers refuse it while locked, or while they still have
				// assignments in a drawn party (a stale plan), and the whole batch is undone.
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
				...after,
			])
			await notifyDropOut({ db, mailer, baseUrl }, plan)
			return { ok: true, value: { dropOut: plan } }
		} catch (err) {
			if (hasDbErrorCode(err, 'last_owner')) return { ok: false, error: 'last_owner' }
			if (!isStaleDropOut(err)) throw err
			// Locked in the meantime, or someone else dropped out first: look again.
		}
	}
	return { ok: false, error: 'party_not_open' }
}
