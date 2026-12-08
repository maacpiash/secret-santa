import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMember, createTestParty, createUser, inviteByEmail, setPartyStatus, testDb } from '../../../tests/fixtures'
import type { PartyId, UserId } from '../../domain/types'
import { account, session, user } from '../../infrastructure/data/auth-schema'
import { assignments, invites, parties, partyMembers } from '../../infrastructure/data/schema'
import { deleteAccount, previewDeleteAccount } from './delete-account'

const db = testDb()
const partyExists = async (id: PartyId) => !!(await db.select().from(parties).where(eq(parties.id, id)).get())
const membersOf = async (id: PartyId) =>
  (await db.select({ userId: partyMembers.userId }).from(partyMembers).where(eq(partyMembers.partyId, id)).all()).map((m) => m.userId)

describe('deleteAccount', () => {
  it('deletes parties the account created, for everyone in them', async () => {
    const { owner, partyId } = await createTestParty(db, 'Mine')
    const guest = await addMember(db, partyId)
    await inviteByEmail(db, owner, partyId, 'pending@example.com')

    expect(await deleteAccount({ db }, owner)).toEqual({ ok: true, value: undefined })
    expect(await partyExists(partyId)).toBe(false)
    expect(await db.select().from(invites).where(eq(invites.partyId, partyId)).all()).toEqual([])
    // The guest's account is untouched.
    expect(await db.select().from(user).where(eq(user.id, guest.id)).get()).toBeDefined()
  })

  it("removes a guest from other people's parties, which carry on", async () => {
    const { owner, partyId } = await createTestParty(db)
    const me = await addMember(db, partyId)
    await deleteAccount({ db }, me)
    expect(await partyExists(partyId)).toBe(true)
    expect(await membersOf(partyId)).toEqual([owner.id])
  })

  it('removes a co-host, hands their invites to another host, and clears "approved by"', async () => {
    const { owner, partyId } = await createTestParty(db)
    const me = await addMember(db, partyId, { role: 'owner' })
    const guest = await addMember(db, partyId)
    await db.update(partyMembers).set({ approvedBy: me.id }).where(eq(partyMembers.userId, guest.id))
    await inviteByEmail(db, me, partyId, 'friend@example.com')

    await deleteAccount({ db }, me)
    expect(await partyExists(partyId)).toBe(true)
    expect((await membersOf(partyId)).sort()).toEqual([owner.id, guest.id].sort())
    const invite = await db.select().from(invites).where(eq(invites.partyId, partyId)).get()
    expect(invite?.invitedBy).toBe(owner.id)
    expect(invite?.revokedAt).toBeNull()
    expect((await db.select().from(partyMembers).where(eq(partyMembers.userId, guest.id)).get())?.approvedBy).toBeNull()
  })

  it("deletes a party someone else created when this account is its only host (it couldn't be run)", async () => {
    const { owner, partyId } = await createTestParty(db)
    const me = await addMember(db, partyId, { role: 'owner' })
    await db.update(partyMembers).set({ status: 'removed', role: 'guest' }).where(eq(partyMembers.userId, owner.id))
    expect((await previewDeleteAccount({ db }, me)).partiesDeleted.map((p) => p.id)).toEqual([partyId])

    await deleteAccount({ db }, me)
    expect(await partyExists(partyId)).toBe(false)
  })

  it('removes the assignments to and from the account in a drawn party', async () => {
    const { owner, partyId } = await createTestParty(db)
    const [me, a, b] = [await addMember(db, partyId), await addMember(db, partyId), await addMember(db, partyId)]
    await setPartyStatus(db, partyId, 'locked')
    const pairs: [UserId, UserId][] = [[owner.id, me.id], [me.id, a.id], [a.id, b.id], [b.id, owner.id]]
    for (const [giverId, recipientId] of pairs) {
      await db.insert(assignments).values({ partyId, giverId, recipientId, createdAt: new Date() })
    }
    await db.update(parties).set({ status: 'drawn', drawnBy: owner.id }).where(eq(parties.id, partyId))

    await deleteAccount({ db }, me)
    const left = await db.select().from(assignments).where(eq(assignments.partyId, partyId)).all()
    expect(left.map((r) => `${r.giverId}→${r.recipientId}`).sort()).toEqual([`${a.id}→${b.id}`, `${b.id}→${owner.id}`].sort())
  })

  it('deletes the user, their sessions and linked accounts, and invites they accepted', async () => {
    const { owner, partyId } = await createTestParty(db)
    const me = await createUser(db)
    const now = new Date()
    await db.insert(session).values({ id: crypto.randomUUID(), token: crypto.randomUUID(), userId: me.id, expiresAt: new Date(Date.now() + 1e6), createdAt: now, updatedAt: now })
    await db.insert(account).values({ id: crypto.randomUUID(), accountId: `g-${me.id}`, providerId: 'google', userId: me.id, createdAt: now, updatedAt: now })
    await inviteByEmail(db, owner, partyId, `${me.id}@example.test`)
    await db.update(invites).set({ acceptedAt: now, acceptedBy: me.id }).where(eq(invites.partyId, partyId))

    await deleteAccount({ db }, me)
    expect(await db.select().from(user).where(eq(user.id, me.id)).get()).toBeUndefined()
    expect(await db.select().from(session).where(eq(session.userId, me.id)).all()).toEqual([])
    expect(await db.select().from(account).where(eq(account.userId, me.id)).all()).toEqual([])
    expect(await db.select().from(invites).where(eq(invites.partyId, partyId)).all()).toEqual([])
  })

  it("doesn't delete the platform owner", async () => {
    const admin = { ...(await createUser(db, 'user')), role: 'admin' as const }
    expect(await deleteAccount({ db }, admin)).toEqual({ ok: false, error: 'platform_owner' })
    expect(await db.select().from(user).where(eq(user.id, admin.id)).get()).toBeDefined()
  })
})

describe('previewDeleteAccount', () => {
  it('splits parties into deleted and left, with their status', async () => {
    const mine = await createTestParty(db, 'A mine')
    const theirs = await createTestParty(db, 'B theirs')
    await db.insert(partyMembers).values({ partyId: theirs.partyId, userId: mine.owner.id, role: 'guest', status: 'approved', source: 'link', joinedAt: new Date() })
    await setPartyStatus(db, theirs.partyId, 'locked')

    expect(await previewDeleteAccount({ db }, mine.owner)).toEqual({
      partiesDeleted: [{ id: mine.partyId, name: 'A mine' }],
      partiesLeft: [{ id: theirs.partyId, name: 'B theirs', status: 'locked' }],
    })
  })
})
