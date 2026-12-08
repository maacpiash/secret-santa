// The editable details of a party (name, budget, swap date): validating what an owner typed,
// and turning stored values back into form values. Pure, so it's shared by create and edit.
import type { IsoDate } from '../../domain/types'

export const MAX_NAME_LENGTH = 80
const MAX_BUDGET_CENTS = 100_000_00 // $100,000: catches typos, keeps us well inside integer range

export type PartyDetails = { name: string; budgetCents: number | null; swapDate: IsoDate | null }

/** Raw form values, as typed. */
export type PartyDetailsForm = { name: string; budget: string; swapDate: string }
export type PartyDetailsErrors = Partial<Record<keyof PartyDetailsForm, string>>

export type ParsedPartyDetails = { ok: true; value: PartyDetails } | { ok: false; errors: PartyDetailsErrors }

export function parsePartyDetails(form: PartyDetailsForm): ParsedPartyDetails {
  const errors: PartyDetailsErrors = {}

  const name = form.name.trim().replace(/\s+/g, ' ')
  if (!name) errors.name = 'Give the party a name.'
  else if (name.length > MAX_NAME_LENGTH) errors.name = `Keep the name under ${MAX_NAME_LENGTH} characters.`

  const budgetCents = parseBudget(form.budget)
  if (budgetCents === undefined) errors.budget = 'Enter the budget as an amount, like 50 or 49.95.'
  else if (budgetCents !== null && budgetCents > MAX_BUDGET_CENTS) errors.budget = 'That budget looks too high.'

  const swapDate = parseIsoDate(form.swapDate)
  if (swapDate === undefined) errors.swapDate = 'Enter a real date.'

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, value: { name, budgetCents: budgetCents!, swapDate: swapDate! } }
}

/** '' → null (no budget); '50', '$49.95', '1,000' → cents; anything else → undefined (invalid). */
export function parseBudget(raw: string): number | null | undefined {
  const value = raw.trim().replace(/^\$/, '').replace(/,/g, '')
  if (!value) return null
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(value)
  if (!match) return undefined
  // String arithmetic, not parseFloat: 0.1 + 0.2 style rounding has no place near money.
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

/** '' → null (no date); a real 'YYYY-MM-DD' calendar date → itself; anything else → undefined. */
export function parseIsoDate(raw: string): IsoDate | null | undefined {
  const value = raw.trim()
  if (!value) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  // Round-trip through Date: '2026-02-30' becomes March 2nd and so fails the comparison.
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? (value as IsoDate) : undefined
}

/** Stored values → what the edit form shows. */
export function toPartyDetailsForm(details: PartyDetails): PartyDetailsForm {
  const c = details.budgetCents
  const budget = c === null ? '' : c % 100 === 0 ? String(c / 100) : `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`
  return { name: details.name, budget, swapDate: details.swapDate ?? '' }
}
