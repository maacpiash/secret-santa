// When someone drops out of a drawn party (leaves, is removed, or deletes their account), the
// Santa takes over: whoever drew them gets their recipient, so the loop stays whole and nobody
// else's pairing changes. If that would leave fewer than 3 people in the draw, the draw is
// cancelled instead and the party reopens. Shared by membership (leave, remove) and auth (delete
// account), which can't import each other. See product-rules.md#dropping-out-after-the-draw.
//
// Use: plan → put `before` ahead of the statement that removes the person, `after` behind it, all
// in one db.batch() → after it succeeds, `notifyDropOut`. The triggers (migration 0004) refuse a
// plan that went stale in between (someone else dropped out first), so the batch fails as a whole:
// call again with a fresh plan (`isStaleDropOut` says when).
import { and, count, eq, inArray, ne, or } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { MIN_DRAW_PARTICIPANTS, type PartyId, type UserId } from '../domain/types'
import { user } from '../infrastructure/data/auth-schema'
import type { Db } from '../infrastructure/data/client'
import { hasDbErrorCode } from '../infrastructure/data/errors'
import { assignments, parties, partyMembers } from '../infrastructure/data/schema'
import { emails, type Mailer } from '../infrastructure/email'

/** What a use case that removes someone needs, to handle the draw. */
export type DropOutDeps = { db: Db; mailer: Mailer; baseUrl: string; now?: () => Date }

export type DropOutPlan =
  /** Not drawn, or they weren't in the draw: nothing to change. */
  | { kind: 'none'; partyId: PartyId }
  /** `santaId` now buys for `recipientId`. */
  | { kind: 'takeover'; partyId: PartyId; leaverId: UserId; santaId: UserId; recipientId: UserId }
  /** Too few left: the draw is undone and the party reopens. `notify`: everyone else still in it. */
  | { kind: 'cancel'; partyId: PartyId; notify: UserId[] }
  /** Their loop was already broken (e.g. a manual fix): just drop their assignments. */
  | { kind: 'detach'; partyId: PartyId; leaverId: UserId }

export async function planDropOut(db: Db, partyId: PartyId, leaverId: UserId): Promise<DropOutPlan> {
  const party = await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get()
  if (party?.status !== 'drawn') return { kind: 'none', partyId }

  const [theirs, others] = await Promise.all([
    db
      .select({ giverId: assignments.giverId, recipientId: assignments.recipientId })
      .from(assignments)
      .where(and(eq(assignments.partyId, partyId), or(eq(assignments.giverId, leaverId), eq(assignments.recipientId, leaverId))))
      .all(),
    db
      .select({ n: count() })
      .from(partyMembers)
      .where(
        and(
          eq(partyMembers.partyId, partyId),
          ne(partyMembers.userId, leaverId),
          eq(partyMembers.status, 'approved'),
          eq(partyMembers.participates, true),
        ),
      )
      .get(),
  ])
  if (theirs.length === 0) return { kind: 'none', partyId }

  if ((others?.n ?? 0) < MIN_DRAW_PARTICIPANTS) {
    const notify = await db
      .select({ id: partyMembers.userId })
      .from(partyMembers)
      .where(and(eq(partyMembers.partyId, partyId), ne(partyMembers.userId, leaverId), eq(partyMembers.status, 'approved')))
      .all()
    return { kind: 'cancel', partyId, notify: notify.map((m) => m.id) }
  }

  const santa = theirs.find((a) => a.recipientId === leaverId)?.giverId
  const recipient = theirs.find((a) => a.giverId === leaverId)?.recipientId
  if (!santa || !recipient || santa === recipient) return { kind: 'detach', partyId, leaverId }
  return { kind: 'takeover', partyId, leaverId, santaId: santa, recipientId: recipient }
}

/** The statements to run around the one that removes the person, in the same batch. */
export function dropOutStatements(db: Db, plan: DropOutPlan, at: Date): { before: BatchItem<'sqlite'>[]; after: BatchItem<'sqlite'>[] } {
  const leaversRows = (leaverId: UserId) =>
    db
      .delete(assignments)
      .where(and(eq(assignments.partyId, plan.partyId), or(eq(assignments.giverId, leaverId), eq(assignments.recipientId, leaverId))))
  switch (plan.kind) {
    case 'none':
      return { before: [], after: [] }
    case 'detach':
      return { before: [leaversRows(plan.leaverId)], after: [] }
    case 'takeover':
      return {
        before: [leaversRows(plan.leaverId)],
        // After the removal: the trigger counts who's still in the draw.
        after: [db.insert(assignments).values({ partyId: plan.partyId, giverId: plan.santaId, recipientId: plan.recipientId, createdAt: at })],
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
export const isStaleDropOut = (err: unknown) => hasDbErrorCode(err, 'invalid_assignment') || hasDbErrorCode(err, 'party_not_open')

/** Emails after the batch: the Santa who takes over, or everyone left when the draw is cancelled. Links only. */
export async function notifyDropOut({ db, mailer, baseUrl }: { db: Db; mailer: Mailer; baseUrl: string }, plan: DropOutPlan) {
  const to = plan.kind === 'takeover' ? [plan.santaId] : plan.kind === 'cancel' ? plan.notify : []
  if (to.length === 0) return

  const [party, people] = await Promise.all([
    db.select({ name: parties.name, emailName: parties.emailName }).from(parties).where(eq(parties.id, plan.partyId)).get(),
    db.select({ email: user.email }).from(user).where(inArray(user.id, to)).all(),
  ])
  if (!party) return
  const from = party.emailName ? { localPart: party.emailName, name: party.name } : undefined
  const partyUrl = new URL(`/parties/${plan.partyId}`, baseUrl).toString()
  await Promise.all(
    people.map((p) =>
      mailer.send(
        plan.kind === 'takeover'
          ? emails.recipientChanged(p.email, { partyName: party.name, url: `${partyUrl}/recipient`, from })
          : emails.drawCancelled(p.email, { partyName: party.name, url: partyUrl, from }),
      ),
    ),
  )
}

/** db.batch() for a list built at run time (its type wants a non-empty tuple). */
export const runBatch = (db: Db, items: BatchItem<'sqlite'>[]) => db.batch(items as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]])

/** How many times a drop-out is tried with a fresh plan before giving up. */
export const DROP_OUT_ATTEMPTS = 3
