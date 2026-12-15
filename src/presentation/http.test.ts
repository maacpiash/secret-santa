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
import { looksLikeEmail, MAX_NEXT_LENGTH, safeNext } from './http'

describe('safeNext', () => {
	it('keeps same-site paths, with their query and fragment', () => {
		expect(safeNext('/parties/abc')).toBe('/parties/abc')
		expect(safeNext('/parties/abc/invites?sent=2#top')).toBe('/parties/abc/invites?sent=2#top')
	})

	it.each([
		['protocol-relative', '//evil.test'],
		['backslash', '/\\evil.test'],
		['tab, which browsers drop', '/\t/evil.test'],
		['newline, which browsers drop', '/\n/evil.test'],
		['carriage return', '/\r/evil.test'],
		['backslash and tab', '/\\\tevil.test'],
		['absolute URL', 'https://evil.test/'],
		['javascript: URL', 'javascript:alert(1)'],
	])('refuses a %s redirect', (_, next) => {
		expect(safeNext(next)).toBe('/')
	})

	it('falls back for anything that is not a string', () => {
		expect(safeNext(undefined)).toBe('/')
		expect(safeNext(['/parties'], '')).toBe('')
	})

	it(`falls back for paths longer than ${MAX_NEXT_LENGTH} characters`, () => {
		expect(safeNext(`/${'a'.repeat(MAX_NEXT_LENGTH)}`)).toBe('/')
	})

	it('returns what a browser would open, so the check and the redirect agree', () => {
		expect(safeNext('/p/tok en')).toBe('/p/tok%20en')
		expect(safeNext('/a/../parties')).toBe('/parties')
	})
})

describe('looksLikeEmail', () => {
	it.each(['ann@example.com', 'ann.lee+santa@mail.example.co.uk', "o'brien@example.com", 'zoë@exämple.com'])(
		'accepts %s',
		(email) => {
			expect(looksLikeEmail(email)).toBe(true)
		}
	)

	it.each([
		['no @', 'ann.example.com'],
		['no dot in the domain', 'ann@example'],
		['an empty domain label', 'ann@example..com'],
		['two @', 'ann@lee@example.com'],
		['a space', 'ann lee@example.com'],
		['a line break', 'ann@example.com\r\nBcc: x@example.com'],
		['a NUL', 'ann\u0000@example.com'],
		['angle brackets', 'Ann <ann@example.com>'],
		['a comma', 'ann@example.com,bob@example.com'],
		['a quote', '"ann"@example.com'],
		['a local part over 64 characters', `${'a'.repeat(65)}@example.com`],
		['over 254 characters', `ann@${'a'.repeat(250)}.com`],
	])('refuses %s', (_, email) => {
		expect(looksLikeEmail(email)).toBe(false)
	})
})
