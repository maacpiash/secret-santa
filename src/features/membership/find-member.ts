// Shared by the owner actions: after a guarded update changes nothing, works out why,
// so the route can say something useful. Reading after the fact is fine here: the write
// itself was already race-safe; this only picks the message.
import { and, eq } from 'drizzle-orm'
import type { MemberRole, MemberStatus, PartyId, PartyStatus, UserId } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type MemberState = { role: MemberRole; status: MemberStatus; partyStatus: PartyStatus }

/** The target member and their party's status; undefined if they were never in it. */
export function findMember(db: Db, partyId: PartyId, userId: UserId): Promise<MemberState | undefined> {
  return db
    .select({ role: partyMembers.role, status: partyMembers.status, partyStatus: parties.status })
    .from(partyMembers)
    .innerJoin(parties, eq(parties.id, partyMembers.partyId))
    .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))
    .get()
}

/** Matches only while the party is open: for guarded updates of who's in the draw. */
export const partyIsOpen = (db: Db, partyId: PartyId) =>
  db
    .select({ id: parties.id })
    .from(parties)
    .where(and(eq(parties.id, partyId), eq(parties.status, 'open')))
