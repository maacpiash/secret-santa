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
// Pure rules about a gift loop (each person gives to the next, the last to the first) that both
// the draw and drop-outs after it need: exclusions, and repairing the loop when someone leaves.

/** May `giver` buy for `recipient`? */
export type Allowed<T> = (giver: T, recipient: T) => boolean

/** A pair's key whichever way round: exclusions are stored smaller id first. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

/** Allowed unless the pair is excluded (both ways). */
export function notExcluded(excluded: Iterable<{ userA: string; userB: string }>): Allowed<string> {
	const keys = new Set([...excluded].map((e) => pairKey(e.userA, e.userB)))
	return (giver, recipient) => !keys.has(pairKey(giver, recipient))
}

/**
 * Someone left a loop, and the person who was buying for them (`santa`) can't take over their
 * recipient (`recipient`): an exclusion. The smallest fix that keeps one loop changes three
 * people's recipients (changing two always splits the loop in two): move someone, `moved`, into
 * the gap. `santa` buys for `moved`, `moved` buys for `recipient`, and whoever was buying for
 * `moved` (`movedSanta`) buys for `moved`'s old recipient (`movedRecipient`) instead.
 *
 * `next`: every remaining giver → recipient, with the gap: `santa` has no recipient and nobody
 * gives to `recipient`. Tries candidates in random order (`randomInt`), so the fix isn't
 * predictable. Returns null when no single move works.
 */
export function findRepair<T>(
	next: ReadonlyMap<T, T>,
	{ santa, recipient }: { santa: T; recipient: T },
	allowed: Allowed<T>,
	randomInt: (maxExclusive: number) => number
): { moved: T; movedSanta: T; movedRecipient: T } | null {
	const santaOf = new Map([...next].map(([g, r]) => [r, g]))
	const candidates = [...next.keys()].filter((x) => x !== santa && x !== recipient && santaOf.has(x))
	for (let i = candidates.length - 1; i > 0; i--) {
		const j = randomInt(i + 1)
		;[candidates[i], candidates[j]] = [candidates[j], candidates[i]]
	}
	for (const moved of candidates) {
		const movedSanta = santaOf.get(moved)!
		const movedRecipient = next.get(moved)!
		if (movedSanta === movedRecipient) continue // would leave them buying for each other
		if (allowed(santa, moved) && allowed(moved, recipient) && allowed(movedSanta, movedRecipient)) {
			return { moved, movedSanta, movedRecipient }
		}
	}
	return null
}
