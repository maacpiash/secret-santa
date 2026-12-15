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
// When someone drops out of a drawn party (leaves, is removed, or deletes their account), the
// Santa takes over: whoever drew them gets their recipient, so the loop stays whole and nobody
// else's pairing changes. If that pair is excluded, the loop is repaired by moving one more person
// (three people get a new recipient: domain/gift-loop.ts findRepair). If that would leave fewer
// than 3 people in the draw, or no repair exists, the draw is cancelled instead and the party
// reopens.
//
// The only code that reads other people's assignments: to work out the change, never to show or
// log it (AGENTS.md hard rule 2). Shared by membership (leave, remove) and auth (delete account),
// which can't import each other. See product-rules.md#dropping-out-after-the-draw.
//
// Use: plan → put `before` ahead of the statement that removes the person, `after` behind it, all
// in one db.batch() → after it succeeds, `notifyDropOut`. The triggers (migrations 0004, 0006) refuse a
// plan that went stale in between (someone else dropped out first), so the batch fails as a whole:
// call again with a fresh plan (`isStaleDropOut` says when).
import { and, count, eq, inArray, ne, or } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { findRepair, notExcluded } from '../domain/gift-loop'
import { MIN_DRAW_PARTICIPANTS, type PartyId, type UserId } from '../domain/types'
import { user } from '../infrastructure/data/auth-schema'
import type { Db } from '../infrastructure/data/client'
import { hasDbErrorCode } from '../infrastructure/data/errors'
import { assignments, exclusions, parties, partyMembers } from '../infrastructure/data/schema'
import { emails, type Mailer } from '../infrastructure/email'
import { cryptoRandomInt } from '../infrastructure/security/random'

/** What a use case that removes someone needs, to handle the draw. */
export type DropOutDeps = { db: Db; mailer: Mailer; baseUrl: string; now?: () => Date }

export type DropOutPlan =
	/** Not drawn, or they weren't in the draw: nothing to change. */
	| { kind: 'none'; partyId: PartyId }
	/** `santaId` now buys for `recipientId`. */
	| { kind: 'takeover'; partyId: PartyId; leaverId: UserId; santaId: UserId; recipientId: UserId }
	/**
	 * The takeover pair is excluded, so `movedId` steps into the gap: `santaId` → `movedId` →
	 * `recipientId`, and `movedSantaId` → `movedRecipientId` closes the gap `movedId` left.
	 */
	| {
			kind: 'repair'
			partyId: PartyId
			leaverId: UserId
			santaId: UserId
			recipientId: UserId
			movedId: UserId
			movedSantaId: UserId
			movedRecipientId: UserId
	  }
	/** Too few left, or no repair: the draw is undone and the party reopens. `notify`: everyone else still in it. */
	| { kind: 'cancel'; partyId: PartyId; notify: UserId[]; reason: 'too_few_left' | 'no_repair' }
	/** Their loop was already broken (e.g. a manual fix): just drop their assignments. */
	| { kind: 'detach'; partyId: PartyId; leaverId: UserId }

export async function planDropOut(
	db: Db,
	partyId: PartyId,
	leaverId: UserId,
	randomInt: (maxExclusive: number) => number = cryptoRandomInt
): Promise<DropOutPlan> {
	const party = await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get()
	if (party?.status !== 'drawn') return { kind: 'none', partyId }

	const [theirs, others] = await Promise.all([
		db
			.select({ giverId: assignments.giverId, recipientId: assignments.recipientId })
			.from(assignments)
			.where(
				and(
					eq(assignments.partyId, partyId),
					or(eq(assignments.giverId, leaverId), eq(assignments.recipientId, leaverId))
				)
			)
			.all(),
		db
			.select({ n: count() })
			.from(partyMembers)
			.where(
				and(
					eq(partyMembers.partyId, partyId),
					ne(partyMembers.userId, leaverId),
					eq(partyMembers.status, 'approved'),
					eq(partyMembers.participates, true)
				)
			)
			.get(),
	])
	if (theirs.length === 0) return { kind: 'none', partyId }

	const cancel = async (reason: 'too_few_left' | 'no_repair'): Promise<DropOutPlan> => {
		const notify = await db
			.select({ id: partyMembers.userId })
			.from(partyMembers)
			.where(
				and(
					eq(partyMembers.partyId, partyId),
					ne(partyMembers.userId, leaverId),
					eq(partyMembers.status, 'approved')
				)
			)
			.all()
		return { kind: 'cancel', partyId, notify: notify.map((m) => m.id), reason }
	}
	if ((others?.n ?? 0) < MIN_DRAW_PARTICIPANTS) return cancel('too_few_left')

	const santa = theirs.find((a) => a.recipientId === leaverId)?.giverId
	const recipient = theirs.find((a) => a.giverId === leaverId)?.recipientId
	if (!santa || !recipient || santa === recipient) return { kind: 'detach', partyId, leaverId }

	const excluded = await db
		.select({ userA: exclusions.userA, userB: exclusions.userB })
		.from(exclusions)
		.where(eq(exclusions.partyId, partyId))
		.all()
	const allowed = notExcluded(excluded)
	if (allowed(santa, recipient))
		return { kind: 'takeover', partyId, leaverId, santaId: santa, recipientId: recipient }

	// The rest of the loop, with the leaver's two assignments taken out (the gap to fill).
	const loop = await db
		.select({ giverId: assignments.giverId, recipientId: assignments.recipientId })
		.from(assignments)
		.where(eq(assignments.partyId, partyId))
		.all()
	const next = new Map(
		loop.filter((a) => a.giverId !== leaverId && a.recipientId !== leaverId).map((a) => [a.giverId, a.recipientId])
	)
	const fix = findRepair(next, { santa, recipient }, allowed, randomInt)
	if (!fix) return cancel('no_repair')
	return {
		kind: 'repair',
		partyId,
		leaverId,
		santaId: santa,
		recipientId: recipient,
		movedId: fix.moved,
		movedSantaId: fix.movedSanta,
		movedRecipientId: fix.movedRecipient,
	}
}

/** The statements to run around the one that removes the person, in the same batch. */
export function dropOutStatements(
	db: Db,
	plan: DropOutPlan,
	at: Date
): { before: BatchItem<'sqlite'>[]; after: BatchItem<'sqlite'>[] } {
	const leaversRows = (leaverId: UserId) =>
		db
			.delete(assignments)
			.where(
				and(
					eq(assignments.partyId, plan.partyId),
					or(eq(assignments.giverId, leaverId), eq(assignments.recipientId, leaverId))
				)
			)
	switch (plan.kind) {
		case 'none':
			return { before: [], after: [] }
		case 'detach':
			return { before: [leaversRows(plan.leaverId)], after: [] }
		case 'takeover':
			return {
				before: [leaversRows(plan.leaverId)],
				// After the removal: the trigger counts who's still in the draw.
				after: [
					db.insert(assignments).values({
						partyId: plan.partyId,
						giverId: plan.santaId,
						recipientId: plan.recipientId,
						createdAt: at,
					}),
				],
			}
		case 'repair': {
			const pair = (giverId: UserId, recipientId: UserId) =>
				and(
					eq(assignments.partyId, plan.partyId),
					eq(assignments.giverId, giverId),
					eq(assignments.recipientId, recipientId)
				)
			const assign = (giverId: UserId, recipientId: UserId) =>
				db.insert(assignments).values({ partyId: plan.partyId, giverId, recipientId, createdAt: at })
			return {
				// Exact pairs: if the plan is stale and one isn't there, a slot stays taken and an insert
				// below fails its trigger, undoing the batch.
				before: [
					leaversRows(plan.leaverId),
					db.delete(assignments).where(pair(plan.movedSantaId, plan.movedId)),
					db.delete(assignments).where(pair(plan.movedId, plan.movedRecipientId)),
				],
				after: [
					assign(plan.santaId, plan.movedId),
					assign(plan.movedId, plan.recipientId),
					assign(plan.movedSantaId, plan.movedRecipientId),
				],
			}
		}
		case 'cancel':
			return {
				before: [
					db.delete(assignments).where(eq(assignments.partyId, plan.partyId)),
					db
						.update(parties)
						.set({ status: 'open', lockedAt: null, drawnAt: null, drawnBy: null })
						.where(and(eq(parties.id, plan.partyId), eq(parties.status, 'drawn'))),
				],
				after: [],
			}
	}
}

/** The batch failed because the plan went stale (someone else dropped out first): plan again. */
export const isStaleDropOut = (err: unknown) =>
	hasDbErrorCode(err, 'invalid_assignment') || hasDbErrorCode(err, 'party_not_open')

/** Emails after the batch: everyone with a new recipient, or everyone left when the draw is cancelled. Links only. */
export async function notifyDropOut(
	{ db, mailer, baseUrl }: { db: Db; mailer: Mailer; baseUrl: string },
	plan: DropOutPlan
) {
	const to =
		plan.kind === 'takeover'
			? [plan.santaId]
			: plan.kind === 'repair'
				? [plan.santaId, plan.movedId, plan.movedSantaId]
				: plan.kind === 'cancel'
					? plan.notify
					: []
	if (to.length === 0) return

	const [party, people] = await Promise.all([
		db
			.select({ name: parties.name, emailName: parties.emailName })
			.from(parties)
			.where(eq(parties.id, plan.partyId))
			.get(),
		db.select({ email: user.email }).from(user).where(inArray(user.id, to)).all(),
	])
	if (!party) return
	const from = party.emailName ? { localPart: party.emailName, name: party.name } : undefined
	const partyUrl = new URL(`/parties/${plan.partyId}`, baseUrl).toString()
	await Promise.all(
		people.map((p) =>
			mailer.send(
				plan.kind !== 'cancel'
					? emails.recipientChanged(p.email, { partyName: party.name, url: `${partyUrl}/recipient`, from })
					: emails.drawCancelled(p.email, { partyName: party.name, url: partyUrl, reason: plan.reason, from })
			)
		)
	)
}

/** db.batch() for a list built at run time (its type wants a non-empty tuple). */
export const runBatch = (db: Db, items: BatchItem<'sqlite'>[]) =>
	db.batch(items as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]])

/** How many times a drop-out is tried with a fresh plan before giving up. */
export const DROP_OUT_ATTEMPTS = 3
