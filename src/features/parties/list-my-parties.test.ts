import { describe, expect, it } from 'vitest'
import { addMember, createTestParty, testDb } from '../../../tests/fixtures'
import { partyMembers } from '../../infrastructure/data/schema'
import { createParty } from './create-party'
import { listMyParties } from './list-my-parties'

describe('listMyParties', () => {
  const db = testDb()

  it("lists the user's parties, newest first, with their role and status", async () => {
    const { owner, partyId: first } = await createTestParty(db, 'First')
    const second = await createParty({ db, now: () => new Date(Date.now() + 1000) }, owner, {
      name: 'Second',
      budgetCents: null,
      swapDate: null,
      emailName: 'second',
    })
    if (!second.ok) throw new Error()

    const list = await listMyParties({ db }, owner)
    expect(list.map((p) => [p.id, p.name, p.role, p.memberStatus, p.status])).toEqual([
      [second.value.partyId, 'Second', 'owner', 'approved', 'open'],
      [first, 'First', 'owner', 'approved', 'open'],
    ])
  })

  it('includes pending memberships, hides removed ones and other people’s parties', async () => {
    const a = await createTestParty(db, 'Pending here')
    const b = await createTestParty(db, 'Removed from here')
    await createTestParty(db, 'Never joined')
    const guest = await addMember(db, a.partyId, { status: 'pending' })
    await db.insert(partyMembers).values({
      partyId: b.partyId,
      userId: guest.id,
      role: 'guest',
      status: 'removed',
      source: 'link',
      joinedAt: new Date(),
    })

    const list = await listMyParties({ db }, guest)
    expect(list.map((p) => [p.name, p.role, p.memberStatus])).toEqual([['Pending here', 'guest', 'pending']])
  })
})
