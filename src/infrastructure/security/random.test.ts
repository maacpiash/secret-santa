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
import { cryptoRandomInt } from './random'

describe('cryptoRandomInt', () => {
	it('stays in range and reaches every value', () => {
		const seen = new Set<number>()
		for (let i = 0; i < 2000; i++) {
			const n = cryptoRandomInt(7)
			expect(Number.isInteger(n) && n >= 0 && n < 7).toBe(true)
			seen.add(n)
		}
		expect(seen.size).toBe(7)
	})

	it('returns 0 when there is only one choice', () => {
		expect(cryptoRandomInt(1)).toBe(0)
	})

	it.each([0, -1, 1.5, Number.NaN, 2 ** 32 + 1])('refuses %s', max => {
		expect(() => cryptoRandomInt(max)).toThrow(RangeError)
	})
})

describe('cryptoRandomInt, for a range that 2^32 is not a multiple of', () => {
	it('throws away draws past the last whole multiple, so every result stays in range', () => {
		// Just over half of 2^32: about half the raw draws are past the last multiple and drawn again.
		const max = 2 ** 31 + 1
		for (let i = 0; i < 64; i++) {
			const n = cryptoRandomInt(max)
			expect(Number.isInteger(n) && n >= 0 && n < max).toBe(true)
		}
	})
})
