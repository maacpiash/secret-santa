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
// Use: `dropOut(deps, leaverId, tryOnce)`. Each try, `tryOnce` checks what it needs and returns the
// statements that take the person out; this module plans the draw change, puts its statements
// around those in one db.batch(), and emails whoever it affects. The triggers (migrations 0004,
// 0006) refuse a plan that went stale in between (someone else dropped out first), so the batch
// fails as a whole and we plan again, up to DROP_OUT_ATTEMPTS times. Callers get back only what
// happened to each draw (DropOutOutcome), never who buys for whom.
import { and, count, eq, inArray, ne, or } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { findRepair, notExcluded } from '../domain/gift-loop'
import { MIN_DRAW_PARTICIPANTS, type PartyId, type Result, type UserId } from '../domain/types'
import { user } from '../infrastructure/data/auth-schema'
import type { Db } from '../infrastructure/data/client'
import { hasDbErrorCode } from '../infrastructure/data/errors'
import { assignments, exclusions, parties, partyMembers } from '../infrastructure/data/schema'
import { emails, type Mailer } from '../infrastructure/email'
import { cryptoRandomInt } from '../infrastructure/security/random'

/** What a use case that removes someone needs, to handle the draw. */
export type DropOutDeps = { db: Db; mailer: Mailer; baseUrl: string; now?: () => Date }

type CancelReason = 'too_few_left' | 'no_repair'

type DropOutPlan =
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
	| { kind: 'cancel'; partyId: PartyId; notify: UserId[]; reason: CancelReason }
	/** Their loop was already broken (e.g. a manual fix): just drop their assignments. */
	| { kind: 'detach'; partyId: PartyId; leaverId: UserId }

async function planDropOut(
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

	const cancel = async (reason: CancelReason): Promise<DropOutPlan> => {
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
		return { kind: 'cancel', partyId, notify: notify.map(m => m.id), reason }
	}
	if ((others?.n ?? 0) < MIN_DRAW_PARTICIPANTS) return cancel('too_few_left')

	const santa = theirs.find(a => a.recipientId === leaverId)?.giverId
	const recipient = theirs.find(a => a.giverId === leaverId)?.recipientId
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
		loop.filter(a => a.giverId !== leaverId && a.recipientId !== leaverId).map(a => [a.giverId, a.recipientId])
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
function dropOutStatements(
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
const isStaleDropOut = (err: unknown) =>
	hasDbErrorCode(err, 'invalid_assignment') || hasDbErrorCode(err, 'party_not_open')

/** Emails after the batch: everyone with a new recipient, or everyone left when the draw is cancelled. Links only. */
async function notifyDropOut({ db, mailer, baseUrl }: { db: Db; mailer: Mailer; baseUrl: string }, plan: DropOutPlan) {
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
		people.map(p =>
			mailer.send(
				plan.kind !== 'cancel'
					? emails.recipientChanged(p.email, { partyName: party.name, url: `${partyUrl}/recipient`, from })
					: emails.drawCancelled(p.email, { partyName: party.name, url: partyUrl, reason: plan.reason, from })
			)
		)
	)
}

/** What a drop-out did to a party's draw, for the audit log: never who buys for whom. */
export type DropOutOutcome =
	| { kind: 'none' | 'takeover' | 'repair' | 'detach'; partyId: PartyId }
	| { kind: 'cancel'; partyId: PartyId; reason: CancelReason }

const outcomeOf = (plan: DropOutPlan): DropOutOutcome =>
	plan.kind === 'cancel'
		? { kind: 'cancel', partyId: plan.partyId, reason: plan.reason }
		: { kind: plan.kind, partyId: plan.partyId }

type Statements = BatchItem<'sqlite'>[]

/** One try: refuse, or say which parties they leave and the statements that take them out. */
export type DropOutTry<E extends string> =
	| { refuse: E }
	| {
			/** Parties that aren't drawn, or where they aren't in the draw, need no change. */
			partyIds: PartyId[]
			/** `remove` takes them out: the draw changes go around it, `first` and `last` around those. */
			statements: (at: Date) => { first?: Statements; remove: Statements; last?: Statements }
	  }

/** How many times a drop-out is tried with a fresh plan before giving up. */
const DROP_OUT_ATTEMPTS = 3

/**
 * Takes `leaverId` out of parties, handling each party's draw (see the top of this file).
 * `onError` turns a database error the caller expects into one of its refusals, or into 'retry'
 * (try again: `tryOnce` will see what changed); anything else is thrown. 'gave_up': every try went
 * stale.
 */
export async function dropOut<E extends string>(
	{ db, mailer, baseUrl, now = () => new Date() }: DropOutDeps,
	leaverId: UserId,
	tryOnce: () => Promise<DropOutTry<E>>,
	onError: (err: unknown) => E | 'retry' | undefined = () => undefined
): Promise<Result<DropOutOutcome[], E | 'gave_up'>> {
	for (let attempt = 0; attempt < DROP_OUT_ATTEMPTS; attempt++) {
		const next = await tryOnce()
		if ('refuse' in next) return { ok: false, error: next.refuse }

		const at = now()
		const plans = await Promise.all(next.partyIds.map(partyId => planDropOut(db, partyId, leaverId)))
		const changes = plans.map(plan => dropOutStatements(db, plan, at))
		const { first = [], remove, last = [] } = next.statements(at)
		const batch = [
			...first,
			...changes.flatMap(c => c.before),
			...remove,
			// After the removal: the triggers count who's still in the draw.
			...changes.flatMap(c => c.after),
			...last,
		]
		try {
			await db.batch(batch as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]) // its type wants a non-empty tuple
		} catch (err) {
			if (isStaleDropOut(err)) continue
			const handled = onError(err)
			if (handled === undefined) throw err
			if (handled === 'retry') continue
			return { ok: false, error: handled }
		}
		for (const plan of plans) await notifyDropOut({ db, mailer, baseUrl }, plan)
		return { ok: true, value: plans.map(outcomeOf) }
	}
	return { ok: false, error: 'gave_up' }
}
