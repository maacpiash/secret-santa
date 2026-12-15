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
import { MAX_NAME_LENGTH, readCode, readName } from './code-form'

describe('readCode', () => {
	it.each([
		['493817', '493817'],
		[' 493817 ', '493817'],
		['493 817', '493817'],
		['493-817', '493817'],
		['４９３８１７', '493817'], // full-width digits
	])('reads %j as %j', (typed, code) => {
		expect(readCode(typed)).toBe(code)
	})

	it('leaves anything else for the 6-digit check to refuse', () => {
		expect(readCode('49381x')).toBe('49381x')
	})
})

describe('readName', () => {
	it('puts the name on one line and collapses whitespace', () => {
		expect(readName('  Ann \r\n Bcc: x\t Lee  ')).toBe('Ann Bcc: x Lee')
		expect(readName('Ann\0Lee')).toBe('Ann Lee')
	})

	it(`keeps at most ${MAX_NAME_LENGTH} characters, without splitting an emoji`, () => {
		expect(readName('a'.repeat(59) + '🎅🎅')).toBe('a'.repeat(59) + '🎅')
		expect(readName('a'.repeat(200))).toHaveLength(MAX_NAME_LENGTH)
	})

	it('leaves ordinary names alone', () => {
		expect(readName('Zoë O’Brien-Smith')).toBe('Zoë O’Brien-Smith')
	})
})
