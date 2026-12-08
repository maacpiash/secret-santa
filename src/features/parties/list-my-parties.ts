// The home page: every party the user belongs to (pending included, so they can see they're
// waiting), with their role. Removed memberships are hidden.
import { desc, eq, and, ne } from 'drizzle-orm'
import type { Actor } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type MyParty = Awaited<ReturnType<typeof listMyParties>>[number]

export async function listMyParties({ db }: { db: Db }, actor: Actor) {
  return db
    .select({
      id: parties.id,
      name: parties.name,
      status: parties.status,
      swapDate: parties.swapDate,
      role: partyMembers.role,
      memberStatus: partyMembers.status,
    })
    .from(partyMembers)
    .innerJoin(parties, eq(parties.id, partyMembers.partyId))
    .where(and(eq(partyMembers.userId, actor.id), ne(partyMembers.status, 'removed')))
    .orderBy(desc(parties.createdAt))
    .all()
}
