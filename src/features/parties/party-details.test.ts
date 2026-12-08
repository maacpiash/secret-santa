import { describe, expect, it } from 'vitest'
import { parseBudget, parseIsoDate, parsePartyDetails, toPartyDetailsForm } from './party-details'

describe('parseBudget', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['50', 5000],
    ['$50', 5000],
    ['49.95', 4995],
    ['49.5', 4950],
    ['1,000', 100000],
    ['0', 0],
  ])('%j → %j', (raw, cents) => expect(parseBudget(raw)).toBe(cents))

  it.each(['-5', 'fifty', '49.999', '1e3', '.5', '50.'])('rejects %j', (raw) => expect(parseBudget(raw)).toBeUndefined())
})

describe('parseIsoDate', () => {
  it('accepts real dates and treats blank as none', () => {
    expect(parseIsoDate('2026-12-20')).toBe('2026-12-20')
    expect(parseIsoDate('2028-02-29')).toBe('2028-02-29')
    expect(parseIsoDate('')).toBeNull()
  })

  it.each(['2026-13-01', '2026-02-30', '2027-02-29', '20/12/2026', '2026-1-5'])('rejects %j', (raw) =>
    expect(parseIsoDate(raw)).toBeUndefined(),
  )
})

describe('parsePartyDetails', () => {
  it('trims and collapses the name', () => {
    const r = parsePartyDetails({ name: '  Office   party ', budget: '', swapDate: '' })
    expect(r).toEqual({ ok: true, value: { name: 'Office party', budgetCents: null, swapDate: null } })
  })

  it('reports every invalid field at once', () => {
    const r = parsePartyDetails({ name: ' ', budget: 'lots', swapDate: '2026-13-01' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['budget', 'name', 'swapDate'])
  })

  it('rejects overlong names and absurd budgets', () => {
    const r = parsePartyDetails({ name: 'x'.repeat(81), budget: '100000.01', swapDate: '' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['budget', 'name'])
  })
})

describe('toPartyDetailsForm', () => {
  it('round-trips through parsePartyDetails', () => {
    for (const budgetCents of [null, 0, 5000, 4995, 4950, 5]) {
      const details = { name: 'Party', budgetCents, swapDate: null }
      expect(parsePartyDetails(toPartyDetailsForm(details))).toEqual({ ok: true, value: details })
    }
  })
})
