import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMember, createTestParty, setPartyStatus, testDb } from '../../../tests/fixtures'
import type { IsoDate } from '../../domain/types'
import { parties } from '../../infrastructure/data/schema'
import { updateParty } from './update-party'

describe('updateParty', () => {
  const db = testDb()
  const details = { name: 'Renamed', budgetCents: 2500, swapDate: '2026-12-20' as IsoDate, emailName: 'renamed' }
  const nameOf = async (id: string) => (await db.select().from(parties).where(eq(parties.id, id as never)).get())?.name

  it('lets owners (including co-hosts) edit an open or locked party', async () => {
    const { owner, partyId } = await createTestParty(db)
    const coHost = await addMember(db, partyId, { role: 'owner' })

    expect(await updateParty({ db }, owner, { partyId, details })).toEqual({ ok: true, value: null })
    expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject(details)

    await setPartyStatus(db, partyId, 'locked')
    const r = await updateParty({ db }, coHost, { partyId, details: { ...details, name: 'Locked rename' } })
    expect(r.ok).toBe(true)
    expect(await nameOf(partyId)).toBe('Locked rename')
  })

  it('refuses guests', async () => {
    const { partyId } = await createTestParty(db)
    const guest = await addMember(db, partyId)
    expect(await updateParty({ db }, guest, { partyId, details })).toEqual({ ok: false, error: 'forbidden' })
    expect(await updateParty({ db }, guest, { partyId, details: { budgetCents: 1, swapDate: null } })).toEqual({ ok: false, error: 'forbidden' })
    expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject({ name: 'Office party', budgetCents: 5000 })
  })

  it('once the party is drawn, changes only the budget and swap date', async () => {
    const { owner, partyId } = await createTestParty(db)
    await setPartyStatus(db, partyId, 'drawn')
    expect(await updateParty({ db }, owner, { partyId, details })).toEqual({ ok: false, error: 'party_drawn' })
    expect(await nameOf(partyId)).toBe('Office party')

    const gift = { budgetCents: 7550, swapDate: '2026-12-24' as IsoDate }
    expect(await updateParty({ db }, owner, { partyId, details: gift })).toEqual({ ok: true, value: null })
    expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject({
      ...gift,
      name: 'Office party',
      emailName: 'office-party',
      status: 'drawn',
    })
    // And back to none.
    await updateParty({ db }, owner, { partyId, details: { budgetCents: null, swapDate: null } })
    expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject({ budgetCents: null, swapDate: null })
  })
})
