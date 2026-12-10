// The exclusions page: who in the party can't draw whom. Hosts only: guests never see exclusions,
// since knowing who someone can't draw narrows down who drew you.
import { and, asc, eq } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, PartyStatus, Result, UserId } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { exclusions, parties, partyMembers } from '../../infrastructure/data/schema'

type Person = { userId: UserId; name: string }
export type ExclusionsPage = {
  party: { id: PartyId; name: string; status: PartyStatus }
  /** Approved members: who can be paired. */
  people: Person[]
  /** Pairs where both are still approved members (a pair with someone who left stays stored, unused). */
  pairs: { a: Person; b: Person }[]
}

export async function listExclusions({ db }: { db: Db }, actor: Actor, partyId: PartyId): Promise<Result<ExclusionsPage, PartyAccessError>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access

  const userA = alias(user, 'user_a')
  const userB = alias(user, 'user_b')
  const memberA = alias(partyMembers, 'member_a')
  const memberB = alias(partyMembers, 'member_b')
  const [party, people, pairs] = await Promise.all([
    db.select({ id: parties.id, name: parties.name, status: parties.status }).from(parties).where(eq(parties.id, partyId)).get(),
    db
      .select({ userId: partyMembers.userId, name: user.name })
      .from(partyMembers)
      .innerJoin(user, eq(user.id, partyMembers.userId))
      .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.status, 'approved')))
      .orderBy(asc(user.name))
      .all(),
    db
      .select({ aId: exclusions.userA, aName: userA.name, bId: exclusions.userB, bName: userB.name })
      .from(exclusions)
      .innerJoin(userA, eq(userA.id, exclusions.userA))
      .innerJoin(userB, eq(userB.id, exclusions.userB))
      .innerJoin(memberA, and(eq(memberA.partyId, exclusions.partyId), eq(memberA.userId, exclusions.userA)))
      .innerJoin(memberB, and(eq(memberB.partyId, exclusions.partyId), eq(memberB.userId, exclusions.userB)))
      .where(and(eq(exclusions.partyId, partyId), eq(memberA.status, 'approved'), eq(memberB.status, 'approved')))
      .orderBy(asc(userA.name), asc(userB.name))
      .all(),
  ])
  if (!party) return { ok: false, error: 'party_not_found' }
  return {
    ok: true,
    value: {
      party,
      people,
      pairs: pairs.map((p) => ({ a: { userId: p.aId, name: p.aName }, b: { userId: p.bId, name: p.bName } })),
    },
  }
}
