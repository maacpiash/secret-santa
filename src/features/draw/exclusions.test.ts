// Who can't draw whom: hosts manage the pairs while the party is open; the draw and the database
// keep them.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMember, captureMailer, createPartyOf, isOneLoop, pairingsOf, setPartyStatus, testDb } from '../../../tests/fixtures'
import { notExcluded } from '../../domain/gift-loop'
import type { Actor, PartyId } from '../../domain/types'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { assignments, exclusions, parties } from '../../infrastructure/data/schema'
import { addExclusion } from './add-exclusion'
import { listExclusions } from './list-exclusions'
import { lockParty } from './lock-party'
import { removeExclusion } from './remove-exclusion'
import { runDraw } from './run-draw'

const BASE = 'http://localhost:8787'
const db = testDb()
const pairsIn = (partyId: PartyId) => db.select().from(exclusions).where(eq(exclusions.partyId, partyId)).all()
const drawDeps = () => ({ db, mailer: captureMailer().mailer, baseUrl: BASE })

async function draw(owner: Actor, partyId: PartyId) {
  await lockParty({ db }, owner, partyId)
  return runDraw(drawDeps(), owner, partyId)
}

describe('managing exclusions', () => {
  it('stores a pair once, whichever way round it was given', async () => {
    const { owner, partyId, guests } = await createPartyOf(db, 3)
    const [a, b] = [guests[0].id, guests[1].id]
    expect(await addExclusion({ db }, owner, { partyId, a, b })).toEqual({ ok: true, value: { added: true } })
    expect(await addExclusion({ db }, owner, { partyId, a: b, b: a })).toEqual({ ok: true, value: { added: false } })
    expect(await pairsIn(partyId)).toHaveLength(1)

    const page = await listExclusions({ db }, owner, partyId)
    expect(page.ok && page.value.pairs.map((p) => [p.a.name, p.b.name].sort())).toEqual([['Guest 1', 'Guest 2']])
  })

  it('refuses the same person twice, and people outside the party', async () => {
    const { owner, partyId, guests } = await createPartyOf(db, 3)
    const outsider = (await createPartyOf(db, 2)).guests[0]
    expect(await addExclusion({ db }, owner, { partyId, a: guests[0].id, b: guests[0].id })).toEqual({ ok: false, error: 'same_person' })
    expect(await addExclusion({ db }, owner, { partyId, a: guests[0].id, b: outsider.id })).toEqual({ ok: false, error: 'member_not_found' })
    const pending = await addMember(db, partyId, { status: 'pending' })
    expect(await addExclusion({ db }, owner, { partyId, a: guests[0].id, b: pending.id })).toEqual({ ok: false, error: 'member_not_found' })
  })

  it('is for hosts only: guests can neither see nor change them', async () => {
    const { partyId, guests } = await createPartyOf(db, 3)
    expect(await listExclusions({ db }, guests[0], partyId)).toEqual({ ok: false, error: 'forbidden' })
    expect(await addExclusion({ db }, guests[0], { partyId, a: guests[0].id, b: guests[1].id })).toEqual({ ok: false, error: 'forbidden' })
  })

  it('changes only while the party is open', async () => {
    const { owner, partyId, guests } = await createPartyOf(db, 4)
    const [a, b, c] = guests.map((g) => g.id)
    await addExclusion({ db }, owner, { partyId, a, b })
    await lockParty({ db }, owner, partyId)
    expect(await addExclusion({ db }, owner, { partyId, a, b: c })).toEqual({ ok: false, error: 'party_not_open' })
    expect(await removeExclusion({ db }, owner, { partyId, a, b })).toEqual({ ok: false, error: 'party_not_open' })
    expect(await pairsIn(partyId)).toHaveLength(1)
    // And the database refuses a new pair while locked, whatever the app does.
    await expect(db.insert(exclusions).values({ partyId, userA: a < c ? a : c, userB: a < c ? c : a, createdAt: new Date() })).rejects.toSatisfy(
      (err) => hasDbErrorCode(err, 'party_not_open'),
    )
  })

  it('removes a pair while open', async () => {
    const { owner, partyId, guests } = await createPartyOf(db, 3)
    const [a, b] = [guests[0].id, guests[1].id]
    await addExclusion({ db }, owner, { partyId, a, b })
    expect(await removeExclusion({ db }, owner, { partyId, a: b, b: a })).toEqual({ ok: true, value: { removed: true } })
    expect(await pairsIn(partyId)).toEqual([])
  })
})

describe('the draw with exclusions', () => {
  it('never pairs an excluded couple', async () => {
    for (let run = 0; run < 10; run++) {
      const { owner, partyId, everyone } = await createPartyOf(db, 6)
      const ids = everyone.map((p) => p.id)
      for (let i = 0; i < 6; i += 2) await addExclusion({ db }, owner, { partyId, a: ids[i], b: ids[i + 1] })
      expect((await draw(owner, partyId)).ok).toBe(true)
      const allowed = notExcluded(await pairsIn(partyId))
      const pairs = await pairingsOf(db, partyId)
      expect(isOneLoop(pairs, ids)).toBe(true)
      for (const [g, r] of pairs) expect(allowed(g, r)).toBe(true)
    }
  })

  it('refuses, writing nothing, when the exclusions leave no way to draw', async () => {
    const { owner, partyId, guests } = await createPartyOf(db, 3)
    await addExclusion({ db }, owner, { partyId, a: owner.id, b: guests[0].id })
    await addExclusion({ db }, owner, { partyId, a: owner.id, b: guests[1].id })
    expect(await draw(owner, partyId)).toEqual({ ok: false, error: 'no_valid_draw' })
    expect((await pairingsOf(db, partyId)).size).toBe(0)
    expect((await db.select().from(parties).where(eq(parties.id, partyId)).get())?.status).toBe('locked')
  })

  it('the database refuses an assignment between an excluded pair', async () => {
    const { owner, partyId, guests } = await createPartyOf(db, 3)
    await addExclusion({ db }, owner, { partyId, a: guests[0].id, b: guests[1].id })
    await setPartyStatus(db, partyId, 'locked')
    await expect(
      db.insert(assignments).values({ partyId, giverId: guests[1].id, recipientId: guests[0].id, createdAt: new Date() }),
    ).rejects.toSatisfy((err) => hasDbErrorCode(err, 'invalid_assignment'))
  })
})
