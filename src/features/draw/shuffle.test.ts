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
import { cryptoRandomInt } from '../../infrastructure/security/random'
import { notExcluded } from '../../domain/gift-loop'
import { drawLoop, drawLoopAvoiding, shuffle, type Pair } from './shuffle'

const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`)

/** Follows the gifts from the first giver: one loop means we visit everyone before coming back. */
function loopLength(pairs: Pair<string>[]): number {
	const next = new Map(pairs.map(p => [p.giver, p.recipient]))
	let at = pairs[0].giver
	let steps = 0
	do {
		at = next.get(at)!
		steps++
	} while (at !== pairs[0].giver && steps <= pairs.length)
	return steps
}

describe('shuffle', () => {
	it('returns the same items in some order, leaving the input alone', () => {
		const input = people(10)
		const out = shuffle(input, cryptoRandomInt)
		expect([...out].sort()).toEqual([...input].sort())
		expect(input).toEqual(people(10))
	})

	it('asks for a position in the unshuffled part each time (Fisher–Yates)', () => {
		const asked: number[] = []
		shuffle(people(5), max => (asked.push(max), 0))
		expect(asked).toEqual([5, 4, 3, 2])
	})
})

describe('drawLoop', () => {
	it.each([2, 3, 4, 5, 10, 31])(
		'with %i people: everyone gives once and receives once, in one loop, never to themselves',
		n => {
			for (let run = 0; run < 200; run++) {
				const pairs = drawLoop(people(n), cryptoRandomInt)
				expect(pairs).toHaveLength(n)
				expect(new Set(pairs.map(p => p.giver)).size).toBe(n)
				expect(new Set(pairs.map(p => p.recipient)).size).toBe(n)
				expect(pairs.every(p => p.giver !== p.recipient)).toBe(true)
				expect(loopLength(pairs)).toBe(n)
			}
		}
	)

	it('makes each possible loop about equally often', () => {
		// 4 people have 3! = 6 possible loops; 6000 draws should give each about 1000.
		const counts = new Map<string, number>()
		for (let run = 0; run < 6000; run++) {
			const pairs = drawLoop(people(4), cryptoRandomInt)
			const key = pairs
				.map(p => `${p.giver}>${p.recipient}`)
				.sort()
				.join(',')
			counts.set(key, (counts.get(key) ?? 0) + 1)
		}
		expect(counts.size).toBe(6)
		for (const count of counts.values()) expect(count).toBeGreaterThan(800) // > 6 standard deviations below 1000
	})

	it('refuses fewer than 2 people, or the same person twice', () => {
		expect(() => drawLoop(['a'], cryptoRandomInt)).toThrow(RangeError)
		expect(() => drawLoop(['a', 'a', 'b'], cryptoRandomInt)).toThrow(RangeError)
	})
})

describe('drawLoopAvoiding', () => {
	it('refuses fewer than two people, or anyone twice', () => {
		expect(() => drawLoopAvoiding(['Ann'], cryptoRandomInt, () => true)).toThrow(RangeError)
		expect(() => drawLoopAvoiding(['Ann', 'Bob', 'Ann'], cryptoRandomInt, () => true)).toThrow(RangeError)
	})

	const couples = (n: number) =>
		Array.from({ length: n / 2 }, (_, i) => ({ userA: `p${2 * i}`, userB: `p${2 * i + 1}` }))

	it.each([4, 6, 10, 30])('with %i people in couples: one loop, and nobody draws their partner', n => {
		const allowed = notExcluded(couples(n))
		for (let run = 0; run < 100; run++) {
			const pairs = drawLoopAvoiding(people(n), cryptoRandomInt, allowed)!
			expect(loopLength(pairs)).toBe(n)
			expect(pairs.every(p => allowed(p.giver, p.recipient))).toBe(true)
		}
	})

	it('finds the rare allowed loop when shuffling alone would almost never hit it', () => {
		// 9 people who may only buy for their neighbours on a circle: 2 allowed loops out of 8! = 40320.
		const n = 9
		const allowed = (g: string, r: string) => {
			const d = Math.abs(Number(g.slice(1)) - Number(r.slice(1)))
			return d === 1 || d === n - 1
		}
		const pairs = drawLoopAvoiding(people(n), cryptoRandomInt, allowed)!
		expect(loopLength(pairs)).toBe(n)
		expect(pairs.every(p => allowed(p.giver, p.recipient))).toBe(true)
	})

	it('returns null when no loop is possible', () => {
		// p0 can't draw, or be drawn by, anyone but p1: no loop of 3 works.
		const allowed = notExcluded([{ userA: 'p0', userB: 'p2' }])
		expect(drawLoopAvoiding(people(3), cryptoRandomInt, allowed)).toBeNull()
		// Someone excluded from everyone.
		expect(drawLoopAvoiding(people(4), cryptoRandomInt, (g, r) => g !== 'p3' && r !== 'p3')).toBeNull()
	})
})
