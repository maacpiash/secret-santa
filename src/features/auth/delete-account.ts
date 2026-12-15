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
// Deleting your own account, and what it takes with it:
// - parties you created, and parties where you're the only host (nobody would be left to run them),
//   for everyone in them;
// - your place in every other party; after a draw, whoever was buying for you takes over your
//   recipient, or the draw is cancelled if too few would be left (application/drop-out.ts);
// - your sessions and linked Google account (they cascade from `user`).
// Elsewhere, references to you are cleared: invites you sent pass to another host of that party,
// and "approved by" / "drawn by" become empty.
import { and, eq, inArray, ne, notExists, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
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
import type { Actor, PartyId, PartyStatus, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites, parties, partyMembers } from '../../infrastructure/data/schema'

export type DeleteAccountError = 'platform_owner'

type PartyRef = { id: PartyId; name: string }
export type DeleteAccountPreview = {
	/** Deleted for everyone. */
	partiesDeleted: PartyRef[]
	/** You're removed from these; they carry on. */
	partiesLeft: (PartyRef & { status: PartyStatus })[]
}

/** The parties that go with the account: created by it, or with it as the only approved host. */
function goesWithAccount(db: Db, actor: Actor): SQL {
	const mine = alias(partyMembers, 'mine')
	const other = alias(partyMembers, 'other_host')
	return or(
		eq(parties.createdBy, actor.id),
		and(
			inArray(
				parties.id,
				db
					.select({ id: mine.partyId })
					.from(mine)
					.where(and(eq(mine.userId, actor.id), eq(mine.role, 'owner'), eq(mine.status, 'approved')))
			),
			notExists(
				db
					.select({ one: sql`1` })
					.from(other)
					.where(
						and(
							eq(other.partyId, parties.id),
							ne(other.userId, actor.id),
							eq(other.role, 'owner'),
							eq(other.status, 'approved')
						)
					)
			)
		)
	)!
}

/** What deleting would do, for the confirmation. */
export async function previewDeleteAccount({ db }: { db: Db }, actor: Actor): Promise<DeleteAccountPreview> {
	const goes = goesWithAccount(db, actor)
	const rows = await db
		.select({ id: parties.id, name: parties.name, status: parties.status, goes: sql<number>`${goes}` })
		.from(partyMembers)
		.innerJoin(parties, eq(parties.id, partyMembers.partyId))
		.where(and(eq(partyMembers.userId, actor.id), ne(partyMembers.status, 'removed')))
		.orderBy(parties.name)
		.all()
	return {
		partiesDeleted: rows.filter((r) => r.goes).map(({ id, name }) => ({ id, name })),
		partiesLeft: rows.filter((r) => !r.goes).map(({ id, name, status }) => ({ id, name, status })),
	}
}

/** `dropOuts`: what happened to each drawn party they were in (already emailed about), for the audit log. */
export async function deleteAccount(
	{ db, mailer, baseUrl, now = () => new Date() }: DropOutDeps,
	actor: Actor
): Promise<Result<{ dropOuts: DropOutPlan[] }, DeleteAccountError>> {
	// The platform owner's account anchors organiser invites and the platform itself.
	if (actor.role === 'admin') return { ok: false, error: 'platform_owner' }

	for (let attempt = 0; ; attempt++) {
		// Drawn parties that carry on without me: the Santa takes over, or the draw is cancelled.
		const { partiesLeft } = await previewDeleteAccount({ db }, actor)
		const at = now()
		const plans = await Promise.all(
			partiesLeft.filter((p) => p.status === 'drawn').map((p) => planDropOut(db, p.id, actor.id))
		)
		const changes = plans.map((plan) => dropOutStatements(db, plan, at))
		try {
			await runBatch(db, deleteStatements(db, actor, changes))
			for (const plan of plans) await notifyDropOut({ db, mailer, baseUrl }, plan)
			return { ok: true, value: { dropOuts: plans } }
		} catch (err) {
			// Someone else dropped out of one of those parties first: plan again. In the end, delete
			// anyway: losing the takeover (a manual fix) beats refusing to delete an account.
			if (!isStaleDropOut(err) || attempt >= DROP_OUT_ATTEMPTS - 1) throw err
		}
	}
}

function deleteStatements(db: Db, actor: Actor, changes: ReturnType<typeof dropOutStatements>[]) {
	const me = actor.id
	const otherHost = alias(partyMembers, 'other_host')
	// One batch (a transaction), in foreign-key order. Each statement works from what's in the
	// database at that moment, so nothing can slip in between a check and a write.
	return [
		// Cascades to their members, invites and assignments.
		db.delete(parties).where(goesWithAccount(db, actor)),
		// Invites I sent in parties that carry on: hand them to another host, so they still work.
		// Every such party has one (else it went above); if not, NOT NULL fails and nothing happens.
		db
			.update(invites)
			.set({
				invitedBy: sql`(${db
					.select({ id: otherHost.userId })
					.from(otherHost)
					.where(
						and(
							eq(otherHost.partyId, invites.partyId),
							ne(otherHost.userId, me),
							eq(otherHost.role, 'owner'),
							eq(otherHost.status, 'approved')
						)
					)
					.orderBy(otherHost.joinedAt)
					.limit(1)})`,
			})
			.where(eq(invites.invitedBy, me)),
		db.update(parties).set({ drawnBy: null }).where(eq(parties.drawnBy, me)),
		db.update(partyMembers).set({ approvedBy: null }).where(eq(partyMembers.approvedBy, me)),
		// Drawn parties: my assignments go (or the whole draw, if it's cancelled)...
		...changes.flatMap((c) => c.before),
		// My memberships elsewhere (cascades to anything left of my assignments).
		db.delete(partyMembers).where(eq(partyMembers.userId, me)),
		// ...and once I'm out, whoever was buying for me takes over my recipient.
		...changes.flatMap((c) => c.after),
		// Invites I accepted: spent, and they hold my address.
		db.delete(invites).where(eq(invites.acceptedBy, me)),
		// Sessions and linked accounts cascade.
		db.delete(user).where(eq(user.id, me)),
	]
}
