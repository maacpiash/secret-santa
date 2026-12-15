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
// Owners run the draw on a locked party: one gift loop through everyone who's approved and in the
// draw, with nobody buying for someone they're excluded from, written with the status change in
// ONE db.batch() (a transaction), then an email to each participant: the party's draw message,
// in the hosts' words or the default, addressed to each by name. A double-click, a retry or
// two owners at once can't draw twice: the second batch fails on the assignments' primary key, or
// on the trigger that only allows them while locked, and nothing of it is written.
import { and, eq } from 'drizzle-orm'
import { loadPartyMessage, loadPartyValues, renderEmailMessage } from '../../application/party-message'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import { notExcluded } from '../../domain/gift-loop'
import { MIN_DRAW_PARTICIPANTS, type Actor, type PartyId, type Result, type UserId } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { assignments, exclusions, parties, partyMembers } from '../../infrastructure/data/schema'
import { emails, type Mailer } from '../../infrastructure/email'
import { cryptoRandomInt } from '../../infrastructure/security/random'
import { partyStatus } from './party-status'
import { drawLoopAvoiding, type RandomInt } from './shuffle'

export type RunDrawError =
	| PartyAccessError
	| 'party_not_locked'
	| 'already_drawn'
	| 'not_enough_participants'
	/** Someone in the draw deleted their account mid-draw. Nothing was written; drawing again works. */
	| 'participants_changed'
	/** The exclusions leave no way to draw everyone. */
	| 'no_valid_draw'

export type RunDrawDeps = { db: Db; mailer: Mailer; baseUrl: string; now?: () => Date; randomInt?: RandomInt }

// D1 allows 100 bound parameters per statement; an assignment row has 4.
const ROWS_PER_INSERT = 25

export async function runDraw(
	{ db, mailer, baseUrl, now = () => new Date(), randomInt = cryptoRandomInt }: RunDrawDeps,
	actor: Actor,
	partyId: PartyId
): Promise<Result<{ participants: number }, RunDrawError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (access.value.partyStatus === 'drawn') return { ok: false, error: 'already_drawn' }
	if (access.value.partyStatus !== 'locked') return { ok: false, error: 'party_not_locked' }

	// The party is locked, so this list can't change (the triggers freeze it), except by someone
	// deleting their account; then the batch fails and nothing is written.
	// Exclusions can't change either: they're only added while the party is open.
	const [party, people, excluded] = await Promise.all([
		db
			.select({ name: parties.name, emailName: parties.emailName })
			.from(parties)
			.where(eq(parties.id, partyId))
			.get(),
		db
			.select({ id: partyMembers.userId, email: user.email, name: user.name })
			.from(partyMembers)
			.innerJoin(user, eq(user.id, partyMembers.userId))
			.where(
				and(
					eq(partyMembers.partyId, partyId),
					eq(partyMembers.status, 'approved'),
					eq(partyMembers.participates, true)
				)
			)
			.all(),
		db
			.select({ userA: exclusions.userA, userB: exclusions.userB })
			.from(exclusions)
			.where(eq(exclusions.partyId, partyId))
			.all(),
	])
	if (!party) return { ok: false, error: 'party_not_found' }
	if (people.length < MIN_DRAW_PARTICIPANTS) return { ok: false, error: 'not_enough_participants' }

	const loop = drawLoopAvoiding(
		people.map((p) => p.id),
		randomInt,
		notExcluded(excluded)
	)
	if (!loop) return { ok: false, error: 'no_valid_draw' }

	const at = now()
	const rows = loop.map(({ giver, recipient }) => ({
		partyId,
		giverId: giver as UserId,
		recipientId: recipient as UserId,
		createdAt: at,
	}))
	const inserts = []
	for (let i = 0; i < rows.length; i += ROWS_PER_INSERT)
		inserts.push(db.insert(assignments).values(rows.slice(i, i + ROWS_PER_INSERT)))

	try {
		// Assignments first: their trigger only accepts them while the party is still locked.
		await db.batch([
			...(inserts as [(typeof inserts)[number], ...typeof inserts]),
			db
				.update(parties)
				.set({ status: 'drawn', drawnAt: at, drawnBy: actor.id })
				.where(and(eq(parties.id, partyId), eq(parties.status, 'locked'))),
		])
	} catch (err) {
		// Nothing was written. Someone else drew or unlocked first, or a participant's row went.
		switch (await partyStatus(db, partyId)) {
			case 'drawn':
				return { ok: false, error: 'already_drawn' }
			case 'open':
				return { ok: false, error: 'party_not_locked' }
			case 'locked':
				console.error('Draw failed while locked', err)
				return { ok: false, error: 'participants_changed' }
			default:
				return { ok: false, error: 'party_not_found' }
		}
	}

	// Each email links to the reveal page, and names only the person it's to (see emails.drawDone).
	const [message, values] = await Promise.all([
		loadPartyMessage(db, partyId, 'draw_email'),
		loadPartyValues(db, partyId),
	])
	const url = new URL(`/parties/${partyId}/recipient`, baseUrl).toString()
	const from = party.emailName ? { localPart: party.emailName, name: party.name } : undefined
	await Promise.all(
		people.map((p) =>
			mailer.send(
				emails.drawDone(p.email, {
					message: renderEmailMessage(message, { ...values, guest_name: p.name }),
					url,
					from,
				})
			)
		)
	)
	return { ok: true, value: { participants: people.length } }
}
