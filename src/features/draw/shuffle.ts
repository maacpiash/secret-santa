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
// The draw itself, as a pure rule: shuffle everyone, then each person gives to the next in the
// shuffled order and the last gives to the first. That makes one single loop, so nobody ever
// draws themselves and nobody is in a closed pair or triangle that would give the game away.
// The random source is injected: the CSPRNG in production (infrastructure/security/random.ts),
// a scripted one in tests.
import type { Allowed } from '../../domain/gift-loop'

/** A uniformly random whole number in [0, maxExclusive). */
export type RandomInt = (maxExclusive: number) => number

/** Fisher–Yates: every ordering equally likely, given a uniform `randomInt`. Doesn't touch `items`. */
export function shuffle<T>(items: readonly T[], randomInt: RandomInt): T[] {
	const order = [...items]
	for (let i = order.length - 1; i > 0; i--) {
		const j = randomInt(i + 1)
		;[order[i], order[j]] = [order[j], order[i]]
	}
	return order
}

export type Pair<T> = { giver: T; recipient: T }

/**
 * One gift loop through everyone. Each of the (n-1)! possible loops is equally likely: a uniform
 * shuffle gives each loop n times, once per starting point.
 */
export function drawLoop<T>(people: readonly T[], randomInt: RandomInt): Pair<T>[] {
	if (people.length < 2) throw new RangeError('A draw needs at least 2 people')
	if (new Set(people).size !== people.length) throw new RangeError('Everyone in a draw must be different')
	const order = shuffle(people, randomInt)
	return order.map((giver, i) => ({ giver, recipient: order[(i + 1) % order.length] }))
}

// Uniform shuffles to try before searching (see drawLoopAvoiding).
const SHUFFLES = 2000
// Steps the search may take before giving up: plenty for a party's worth of people, and a bound
// on the time a host's click can cost when the exclusions make a draw impossible.
const SEARCH_STEPS = 200_000

/**
 * One gift loop through everyone in which every giver is `allowed` to buy for their recipient
 * (exclusions). First reshuffles: each attempt is uniform, so the loop it finds is equally likely
 * to be any allowed one. Couples-style exclusions pass within a few tries. If that keeps failing
 * (many exclusions), a randomised search finds one if it can, though not uniformly. Null when
 * there's none (or the search gave up), so the draw can say so.
 */
export function drawLoopAvoiding<T>(people: readonly T[], randomInt: RandomInt, allowed: Allowed<T>): Pair<T>[] | null {
	if (people.length < 2) throw new RangeError('A draw needs at least 2 people')
	if (new Set(people).size !== people.length) throw new RangeError('Everyone in a draw must be different')
	// Nobody to buy for, or nobody who may buy for them: no loop can exist.
	for (const p of people) {
		if (!people.some((q) => q !== p && allowed(p, q)) || !people.some((q) => q !== p && allowed(q, p))) return null
	}

	for (let attempt = 0; attempt < SHUFFLES; attempt++) {
		const pairs = drawLoop(people, randomInt)
		if (pairs.every((p) => allowed(p.giver, p.recipient))) return pairs
	}

	const order = searchLoop(shuffle(people, randomInt), randomInt, allowed)
	return order?.map((giver, i) => ({ giver, recipient: order[(i + 1) % order.length] })) ?? null
}

/** Depth-first search for an allowed loop, trying people in random order at each step. */
function searchLoop<T>(people: T[], randomInt: RandomInt, allowed: Allowed<T>): T[] | null {
	const path = [people[0]]
	const used = new Set(path)
	let steps = 0
	const extend = (): boolean => {
		if (++steps > SEARCH_STEPS) return false
		const last = path[path.length - 1]
		if (path.length === people.length) return allowed(last, path[0])
		for (const next of shuffle(people, randomInt)) {
			if (used.has(next) || !allowed(last, next)) continue
			path.push(next)
			used.add(next)
			if (extend()) return true
			path.pop()
			used.delete(next)
		}
		return false
	}
	return extend() ? path : null
}
