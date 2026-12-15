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
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, Result } from '../../domain/types'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { partyMembers } from '../../infrastructure/data/schema'
import type { MemberActionInput } from './approve-member'
import { findMember } from './find-member'

export type RemoveMemberError = PartyAccessError | 'member_not_found' | 'party_not_open' | 'member_is_owner'

export async function removeMember(
	{ db, mailer, baseUrl, now = () => new Date() }: DropOutDeps,
	actor: Actor,
	{ partyId, userId }: MemberActionInput
): Promise<Result<{ dropOut: DropOutPlan }, RemoveMemberError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	for (let attempt = 0; attempt < DROP_OUT_ATTEMPTS; attempt++) {
		const member = await findMember(db, partyId, userId)
		if (!member || member.status === 'removed') return { ok: false, error: 'member_not_found' }
		if (member.partyStatus === 'locked') return { ok: false, error: 'party_not_open' }
		if (member.role === 'owner') return { ok: false, error: 'member_is_owner' }

		const at = now()
		const plan = await planDropOut(db, partyId, userId)
		const { before, after } = dropOutStatements(db, plan, at)
		try {
			await runBatch(db, [
				...before,
				// No role or party-status guard in WHERE: if they were made a host in the meantime, the
				// "owners are approved" CHECK fails; if the party was locked, or the plan went stale, a
				// trigger does. Either way the whole batch, draw changes included, is undone.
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
				...after,
			])
			await notifyDropOut({ db, mailer, baseUrl }, plan)
			return { ok: true, value: { dropOut: plan } }
		} catch (err) {
			if (!isStaleDropOut(err) && !hasDbErrorCode(err, 'party_members_owner_ck')) throw err
			// Look again: the checks above say what changed.
		}
	}
	return { ok: false, error: 'party_not_open' }
}
