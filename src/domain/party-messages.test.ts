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
	canUsePlaceholder,
	DEFAULT_MESSAGES,
	fillPlaceholders,
	isEditable,
	kindFromSlug,
	MESSAGE_SLUGS,
	partyPlaceholderValues,
	placeholderNamesIn,
	placeholdersFor,
	sampleValues,
	valuesFor,
} from './party-messages'
import { PARTY_MESSAGE_KINDS, type IsoDate } from './types'

describe('placeholders', () => {
	it('offers each kind only what it can fill in', () => {
		expect(placeholdersFor('invite_email')).toEqual([
			'party_name',
			'host_names',
			'budget',
			'swap_date',
			'inviter_name',
		])
		expect(placeholdersFor('draw_email')).toEqual(['party_name', 'host_names', 'budget', 'swap_date', 'guest_name'])
		expect(placeholdersFor('reveal_page')).toEqual([
			'party_name',
			'host_names',
			'budget',
			'swap_date',
			'guest_name',
			'recipient_name',
		])
	})

	it('never lets an email name who someone is buying for', () => {
		expect(canUsePlaceholder('invite_email', 'recipient_name')).toBe(false)
		expect(canUsePlaceholder('draw_email', 'recipient_name')).toBe(false)
		expect(canUsePlaceholder('reveal_page', 'recipient_name')).toBe(true)
		expect(canUsePlaceholder('reveal_page', 'toString')).toBe(false)
		expect(canUsePlaceholder('reveal_page', '__proto__')).toBe(false)
	})

	it('finds and fills in {{name}} tokens in plain text, on one line', () => {
		expect(placeholderNamesIn('{{a}} {{b}} {{a}} {{ c }} {{D}}')).toEqual(['a', 'b'])
		// Never read again for placeholders; unknown names, and names without a value, come out empty.
		expect(
			fillPlaceholders('{{party_name}} by {{host_names}}! {{made_up}} {{constructor}}', {
				party_name: '{{host_names}}',
			})
		).toBe('{{host_names}} by !')
		// Plain text, not HTML; but never a second line, which could add an email header.
		expect(fillPlaceholders('Hi {{guest_name}}', { guest_name: '<b>Ann</b>\r\nBcc: x@example.test' })).toBe(
			'Hi <b>Ann</b> Bcc: x@example.test'
		)
	})

	it('fills in only what a kind can use', () => {
		const all = sampleValues({ party_name: 'Xmas' }, 'Sam')
		expect(valuesFor('invite_email', all)).toEqual({ party_name: 'Xmas', inviter_name: 'Sam' })
		expect(valuesFor('draw_email', all)).toEqual({ party_name: 'Xmas', guest_name: 'Sam' })
		expect(valuesFor('reveal_page', all)).toEqual({
			party_name: 'Xmas',
			guest_name: 'Sam',
			recipient_name: 'Your recipient',
		})
	})

	it('formats party values for people to read', () => {
		const base = { name: 'Xmas', currency: 'AUD' }
		expect(
			partyPlaceholderValues({
				...base,
				hostNames: ['Ann', 'Bob', 'Cat'],
				budgetCents: 5000,
				swapDate: '2026-12-20' as IsoDate,
			})
		).toEqual({
			party_name: 'Xmas',
			host_names: 'Ann, Bob and Cat',
			budget: '$50',
			swap_date: 'Sunday 20 December 2026',
		})
		expect(
			partyPlaceholderValues({ ...base, hostNames: ['Ann'], budgetCents: 2550, swapDate: null })
		).toMatchObject({
			host_names: 'Ann',
			budget: '$25.50',
			swap_date: '',
		})
		expect(partyPlaceholderValues({ ...base, hostNames: [], budgetCents: null, swapDate: null }).budget).toBe('')
	})

	it('uses only allowed placeholders in the defaults', () => {
		for (const kind of PARTY_MESSAGE_KINDS) {
			const { subject, buttonLabel, bodyHtml } = DEFAULT_MESSAGES[kind]
			for (const name of placeholderNamesIn(`${subject ?? ''} ${buttonLabel ?? ''} ${bodyHtml}`))
				expect(canUsePlaceholder(kind, name)).toBe(true)
		}
	})
})

describe('when a message can change', () => {
	it('follows when it is sent', () => {
		expect(['open', 'locked', 'drawn'].map((s) => isEditable('invite_email', s as never))).toEqual([
			true,
			false,
			false,
		])
		expect(['open', 'locked', 'drawn'].map((s) => isEditable('draw_email', s as never))).toEqual([
			true,
			true,
			false,
		])
		expect(['open', 'locked', 'drawn'].map((s) => isEditable('reveal_page', s as never))).toEqual([
			true,
			true,
			true,
		])
	})
})

describe('URL slugs', () => {
	it('map both ways, and nothing else maps', () => {
		for (const kind of PARTY_MESSAGE_KINDS) expect(kindFromSlug(MESSAGE_SLUGS[kind])).toBe(kind)
		expect(kindFromSlug('invite_email')).toBeNull()
		expect(kindFromSlug('constructor')).toBeNull()
	})
})
