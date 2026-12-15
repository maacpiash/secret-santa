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
import { parseEmailList } from './email-list'

describe('parseEmailList', () => {
	it('splits, lowercases and de-duplicates', () => {
		expect(parseEmailList(' Ann@Example.com\nbob@example.com, ann@example.com;  <cat@example.com>\n\n')).toEqual({
			emails: ['ann@example.com', 'bob@example.com', 'cat@example.com'],
			invalid: [],
			tooMany: false,
		})
	})

	it('reports what doesn’t look like an address', () => {
		expect(parseEmailList('ann@example.com\nbob\nfoo@bar').invalid).toEqual(['bob', 'foo@bar'])
	})

	it('flags more than 50 addresses', () => {
		const many = Array.from({ length: 51 }, (_, i) => `p${i}@example.com`).join('\n')
		expect(parseEmailList(many).tooMany).toBe(true)
	})
})
