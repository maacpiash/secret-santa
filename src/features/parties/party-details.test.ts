/*
 * Secret Santa: a web app for running Secret Santa gift swaps, with private draws.
 * Copyright (C) 2026  Mohammad Abdul Ahad Chowdhury
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */
import { describe, expect, it } from 'vitest'
import {
	emailNameFor,
	parseBudget,
	parseGiftDetails,
	parseIsoDate,
	parsePartyDetails,
	reservedEmailNames,
	toEmailName,
	toPartyDetailsForm,
} from './party-details'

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

	it.each(['-5', 'fifty', '49.999', '1e3', '.5', '50.'])('rejects %j', raw =>
		expect(parseBudget(raw)).toBeUndefined()
	)
})

describe('parseIsoDate', () => {
	it('accepts real dates and treats blank as none', () => {
		expect(parseIsoDate('2026-12-20')).toBe('2026-12-20')
		expect(parseIsoDate('2028-02-29')).toBe('2028-02-29')
		expect(parseIsoDate('')).toBeNull()
	})

	it.each(['2026-13-01', '2026-02-30', '2027-02-29', '20/12/2026', '2026-1-5'])('rejects %j', raw =>
		expect(parseIsoDate(raw)).toBeUndefined()
	)
})

describe('parseGiftDetails (a drawn party: budget and swap date only)', () => {
	it('reads both, blank as none', () => {
		expect(parseGiftDetails({ budget: '$75.50', swapDate: '2026-12-24' })).toEqual({
			ok: true,
			value: { budgetCents: 7550, swapDate: '2026-12-24' },
		})
		expect(parseGiftDetails({ budget: '', swapDate: '' })).toEqual({
			ok: true,
			value: { budgetCents: null, swapDate: null },
		})
	})

	it('reports both errors, worded as on the full form', () => {
		const r = parseGiftDetails({ budget: 'lots', swapDate: '2026-02-30' })
		const full = parsePartyDetails({ name: 'x', budget: 'lots', swapDate: '2026-02-30', emailName: '' })
		expect(r.ok || full.ok).toBe(false)
		if (!r.ok && !full.ok) expect(r.errors).toEqual(full.errors)
	})
})

describe('parsePartyDetails', () => {
	it('trims and collapses the name', () => {
		const r = parsePartyDetails({ name: '  Office   party ', budget: '', swapDate: '', emailName: '' })
		expect(r).toEqual({
			ok: true,
			value: { name: 'Office party', budgetCents: null, swapDate: null, emailName: 'office-party' },
		})
	})

	it('reports every invalid field at once', () => {
		const r = parsePartyDetails({ name: ' ', budget: 'lots', swapDate: '2026-13-01', emailName: 'not valid!' })
		expect(r.ok).toBe(false)
		if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['budget', 'emailName', 'name', 'swapDate'])
	})

	it('puts the name on one line, without control characters or bidi overrides', () => {
		const r = parsePartyDetails({
			name: 'Office\r\nBcc: x\u0000 \u202Eparty',
			budget: '',
			swapDate: '',
			emailName: '',
		})
		expect(r.ok && r.value.name).toBe('Office Bcc: x party')
	})

	it('counts emoji as one character each', () => {
		expect(parsePartyDetails({ name: '🎄'.repeat(80), budget: '', swapDate: '', emailName: '' }).ok).toBe(true)
	})

	it('rejects overlong names and absurd budgets', () => {
		const r = parsePartyDetails({ name: 'x'.repeat(81), budget: '100000.01', swapDate: '', emailName: '' })
		expect(r.ok).toBe(false)
		if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['budget', 'name'])
	})
})

describe('toPartyDetailsForm', () => {
	it('round-trips through parsePartyDetails', () => {
		for (const budgetCents of [null, 0, 5000, 4995, 4950, 5]) {
			const details = { name: 'Party', budgetCents, swapDate: null, emailName: 'party' }
			expect(parsePartyDetails(toPartyDetailsForm(details))).toEqual({ ok: true, value: details })
		}
	})
})

describe('email name', () => {
	const parse = (emailName: string, name = 'Family Christmas', reserved: string[] = []) =>
		parsePartyDetails({ name, budget: '', swapDate: '', emailName }, reserved)

	it('accepts what the owner typed, lowercased', () => {
		expect(parse(' SydGang ')).toMatchObject({ ok: true, value: { emailName: 'sydgang' } })
		expect(parse('family-xmas-2026')).toMatchObject({ ok: true, value: { emailName: 'family-xmas-2026' } })
	})

	it.each(['has space', 'dots.not.allowed', '-leading', 'trailing-', 'double--hyphen', 'x'.repeat(41), 'ümlaut'])(
		'rejects %j',
		bad => {
			expect(parse(bad)).toMatchObject({
				ok: false,
				errors: { emailName: expect.stringContaining('lowercase letters') as string },
			})
		}
	)

	it('refuses reserved names, including the app’s own sender', () => {
		expect(parse('postmaster')).toMatchObject({
			ok: false,
			errors: { emailName: expect.stringContaining('reserved') as string },
		})
		expect(parse('santa', 'Party', ['santa'])).toMatchObject({
			ok: false,
			errors: { emailName: expect.stringContaining('reserved') as string },
		})
	})

	it('is made from the party name when left blank', () => {
		expect(parse('', 'Noël at Mum’s! 2026')).toMatchObject({ ok: true, value: { emailName: 'noel-at-mum-s-2026' } })
		expect(parse('', 'Santa', ['santa'])).toMatchObject({ ok: true, value: { emailName: 'santa-party' } })
	})
})

describe('reservedEmailNames', () => {
	it('reserves the built-in names, and any extra ones, lowercased', () => {
		expect(reservedEmailNames().has('postmaster')).toBe(true)
		expect(reservedEmailNames(['Santa']).has('santa')).toBe(true)
		expect(reservedEmailNames().has('santa')).toBe(false)
	})
})

describe('emailNameFor (the address shown under the field)', () => {
	const reserved = reservedEmailNames(['Santa'])

	it('is what was typed, lowercased, even before it is validated', () => {
		expect(emailNameFor({ name: 'Party', emailName: ' SydGang ' }, reserved)).toBe('sydgang')
		expect(emailNameFor({ name: 'Party', emailName: 'has space' }, reserved)).toBe('has space')
	})

	it('is made from the party name when blank, as on submit', () => {
		expect(emailNameFor({ name: 'Noël at Mum’s! 2026', emailName: '' }, reserved)).toBe('noel-at-mum-s-2026')
		expect(emailNameFor({ name: 'Santa', emailName: '' }, reserved)).toBe('santa-party')
		expect(emailNameFor({ name: 'a\u202Eb', emailName: '' }, reserved)).toBe('ab') // bidi controls dropped first
		expect(emailNameFor({ name: '', emailName: '' }, reserved)).toBe('party')
	})
})

describe('toEmailName', () => {
	it('never produces an empty or overlong name', () => {
		expect(toEmailName('🎄🎁')).toBe('party')
		expect(toEmailName('a'.repeat(100))).toHaveLength(40)
		expect(toEmailName('Admin')).toBe('admin-party')
	})
})
