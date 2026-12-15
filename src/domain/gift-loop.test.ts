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
import { cryptoRandomInt } from '../infrastructure/security/random'
import { findRepair, notExcluded, pairKey } from './gift-loop'

/** Follows a giver → recipient map from `start`: true if it visits all `size` people and comes back. */
function isOneLoop(next: Map<string, string>, size: number) {
	const start = next.keys().next().value!
	let at = start
	for (let i = 0; i < size; i++) at = next.get(at)!
	const seen = new Set<string>()
	for (let i = 0, p = start; i < size; i++, p = next.get(p)!) seen.add(p)
	return next.size === size && at === start && seen.size === size
}

describe('notExcluded', () => {
	it('refuses an excluded pair both ways, and nothing else', () => {
		const allowed = notExcluded([{ userA: 'ann', userB: 'ben' }])
		expect(allowed('ann', 'ben')).toBe(false)
		expect(allowed('ben', 'ann')).toBe(false)
		expect(allowed('ann', 'cat')).toBe(true)
		expect(pairKey('ben', 'ann')).toBe(pairKey('ann', 'ben'))
	})
})

describe('findRepair', () => {
	// ann → ben → cat → dan → eve → fay → ann; ben leaves, so ann (his Santa) would take cat.
	const loop = ['ann', 'ben', 'cat', 'dan', 'eve', 'fay']
	const withGap = () => {
		const next = new Map(loop.map((p, i) => [p, loop[(i + 1) % loop.length]]))
		next.delete('ben')
		next.delete('ann') // ann → ben is gone too: ann has no recipient, nobody gives to cat
		return next
	}

	it('moves one person into the gap: three new recipients, one loop, no excluded pair', () => {
		const allowed = notExcluded([{ userA: 'ann', userB: 'cat' }])
		for (let run = 0; run < 50; run++) {
			const next = withGap()
			const fix = findRepair(next, { santa: 'ann', recipient: 'cat' }, allowed, cryptoRandomInt)!
			expect(fix).not.toBeNull()
			next.set('ann', fix.moved)
			next.set(fix.moved, 'cat')
			next.set(fix.movedSanta, fix.movedRecipient)
			expect(isOneLoop(next, 5)).toBe(true)
			for (const [g, r] of next) expect(allowed(g, r)).toBe(true)
		}
	})

	it('returns null when no single move keeps the exclusions', () => {
		// Ann may only buy for Dan, and Dan and Eve are both needed elsewhere: nothing fits.
		const allowed = (g: string, r: string) => !(g === 'ann' && r !== 'dan') && !(r === 'cat' && g !== 'ann')
		expect(findRepair(withGap(), { santa: 'ann', recipient: 'cat' }, allowed, cryptoRandomInt)).toBeNull()
	})
})
