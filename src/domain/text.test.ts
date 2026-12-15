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
import { charCount, oneLine, personName } from './text'

describe('oneLine', () => {
	it('turns line breaks, tabs, control characters and odd spaces into one space', () => {
		expect(oneLine('  Ann \r\n Lee\t ')).toBe('Ann Lee')
		expect(oneLine('Ann\u0000Lee\u007fx')).toBe('Ann Lee x')
		expect(oneLine('Ann\u2028Lee\u00A0Smith')).toBe('Ann Lee Smith')
	})

	it('drops bidi overrides, which can make a name read as different text', () => {
		expect(oneLine('Ann\u202Eeel\u202C')).toBe('Anneel')
		expect(oneLine('\u2066Ann\u2069')).toBe('Ann')
	})

	it('normalises, so a name typed two ways is the same', () => {
		expect(oneLine('Zoe\u0308')).toBe('Zo\u00EB')
	})

	it('cuts to a number of characters without splitting an emoji, and keeps emoji sequences', () => {
		expect(oneLine('ab🎅🎅', 3)).toBe('ab🎅')
		expect(oneLine('👨\u200D👩\u200D👧 family')).toBe('👨\u200D👩\u200D👧 family')
	})
})

describe('charCount', () => {
	it('counts an emoji as one character', () => {
		expect(charCount('🎅🎅')).toBe(2)
	})
})

describe('personName', () => {
	it('leaves ordinary names alone', () => {
		expect(personName('Zoë O’Brien-Smith')).toBe('Zoë O’Brien-Smith')
	})
})
