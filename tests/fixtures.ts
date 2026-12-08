// Seed helpers for tests that run against D1. Every row gets fresh ids and emails, so tests
// don't depend on each other whether or not storage is shared between them.
import { env } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import type { Actor, MemberRole, MemberStatus, PartyId, PartyStatus, PlatformRole, UserId } from '../src/domain/types'
import { user } from '../src/infrastructure/data/auth-schema'
import { getDb, type Db } from '../src/infrastructure/data/client'
import { parties, partyMembers } from '../src/infrastructure/data/schema'
import { createParty } from '../src/features/parties/create-party'
import { rotateShareLink } from '../src/features/parties/rotate-share-link'

export const testDb = (): Db => getDb(env.DB)

export async function createUser(db: Db, role: PlatformRole = 'user', name = 'Test User'): Promise<Actor> {
  const id = crypto.randomUUID() as UserId
  await db.insert(user).values({ id, name, email: `${id}@example.test`, emailVerified: true, role })
  return { id, role }
}

/** A party created through the real use case, owned by a fresh organiser. */
export async function createTestParty(db: Db, name = 'Office party') {
  const owner = await createUser(db, 'organiser', 'Olive Owner')
  const result = await createParty({ db }, owner, { name, budgetCents: 5000, swapDate: null })
  if (!result.ok) throw new Error(`createParty failed: ${result.error}`)
  return { owner, partyId: result.value.partyId }
}

export async function addMember(
  db: Db,
  partyId: PartyId,
  opts: { role?: MemberRole; status?: MemberStatus; name?: string } = {},
): Promise<Actor> {
  const member = await createUser(db, 'user', opts.name ?? 'Gus Guest')
  const status = opts.status ?? 'approved'
  await db.insert(partyMembers).values({
    partyId,
    userId: member.id,
    role: opts.role ?? 'guest',
    status,
    source: 'link',
    joinedAt: new Date(),
    approvedAt: status === 'approved' ? new Date() : null,
  })
  return member
}

/** Jumps a party's status directly, for setting up a scenario (no triggers guard `parties`). */
export async function setPartyStatus(db: Db, partyId: PartyId, status: PartyStatus) {
  await db.update(parties).set({ status }).where(eq(parties.id, partyId))
}

/** A party with a known share-link token. */
export async function createPartyWithShareLink(db: Db, name = 'Office party') {
  const party = await createTestParty(db, name)
  const token = `token-${crypto.randomUUID()}`
  const result = await rotateShareLink({ db, newToken: () => token }, party.owner, party.partyId)
  if (!result.ok) throw new Error(`rotateShareLink failed: ${result.error}`)
  return { ...party, token }
}

export async function getMember(db: Db, partyId: PartyId, userId: UserId) {
  return db
    .select()
    .from(partyMembers)
    .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))
    .get()
}
