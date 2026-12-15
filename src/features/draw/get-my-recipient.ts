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
// Who the logged-in user is buying for, after the draw. The only place that shows a pairing, and
// it reads one row: the one where giver_id is the current user. No screen lists pairings, not even
// for owners or the platform owner (AGENTS.md hard rule 2). The hosts' note for this page (a
// party message) is filled in here too, with that one name: only its reader sees it.
import { and, eq } from 'drizzle-orm'
import { loadPartyMessage, loadPartyValues, renderPageMessage } from '../../application/party-message'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, IsoDate, PartyId, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { assignments, parties, partyMembers } from '../../infrastructure/data/schema'

export type MyRecipient = {
	party: { id: PartyId; name: string; budgetCents: number | null; currency: string; swapDate: IsoDate | null }
	/**
	 * `buying_for`: here's your recipient. `not_in_draw`: a host left you out of it.
	 * `no_recipient`: you were in the draw but your recipient has since gone (a manual fix for now).
	 */
	outcome: { kind: 'buying_for'; name: string } | { kind: 'not_in_draw' } | { kind: 'no_recipient' }
	/** The hosts' note, as HTML that's safe to put in the page as it is. Only with a recipient; null when they wrote none. */
	message: string | null
}

export async function getMyRecipient(
	{ db }: { db: Db },
	actor: Actor,
	partyId: PartyId
): Promise<Result<MyRecipient, PartyAccessError | 'not_drawn'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'guest')
	if (!access.ok) return access
	if (access.value.partyStatus !== 'drawn') return { ok: false, error: 'not_drawn' }

	const [party, me, mine] = await Promise.all([
		db
			.select({
				id: parties.id,
				name: parties.name,
				budgetCents: parties.budgetCents,
				currency: parties.currency,
				swapDate: parties.swapDate,
			})
			.from(parties)
			.where(eq(parties.id, partyId))
			.get(),
		db
			.select({ participates: partyMembers.participates, name: user.name })
			.from(partyMembers)
			.innerJoin(user, eq(user.id, partyMembers.userId))
			.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, actor.id)))
			.get(),
		db
			.select({ name: user.name })
			.from(assignments)
			.innerJoin(user, eq(user.id, assignments.recipientId))
			.where(and(eq(assignments.partyId, partyId), eq(assignments.giverId, actor.id)))
			.get(),
	])
	if (!party || !me) return { ok: false, error: 'party_not_found' }

	const outcome: MyRecipient['outcome'] = mine
		? { kind: 'buying_for', name: mine.name }
		: me.participates
			? { kind: 'no_recipient' }
			: { kind: 'not_in_draw' }
	let message: string | null = null
	if (mine) {
		const [template, values] = await Promise.all([
			loadPartyMessage(db, partyId, 'reveal_page'),
			loadPartyValues(db, partyId),
		])
		message = renderPageMessage(template, { ...values, guest_name: me.name, recipient_name: mine.name })
	}
	return { ok: true, value: { party, outcome, message } }
}
