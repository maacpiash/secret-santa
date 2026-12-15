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
// Try the draw from the command line, without the app or a database: give names and who can't
// draw whom, and it prints a gift loop made by the same code the app uses (drawLoopAvoiding,
// notExcluded, cryptoRandomInt). With --leave, it also shows what happens when someone drops out
// after the draw: the Santa takes over, the loop is repaired, or the draw is cancelled, decided
// in the same order as planDropOut in src/application/drop-out.ts.
//
//   bun scripts/try-draw.ts Ann Bob Cat Dan Eve --not Ann:Bob --not Cat:Dan
//   bun scripts/try-draw.ts Ann Bob Cat Dan Eve --not Ann:Bob --leave Cat
//
// Never imported by the Worker.
import { parseArgs } from 'node:util'
import { findRepair, notExcluded } from '../src/domain/gift-loop'
import { MIN_DRAW_PARTICIPANTS } from '../src/domain/types'
import { drawLoopAvoiding, type Pair } from '../src/features/draw/shuffle'
import { cryptoRandomInt } from '../src/infrastructure/security/random'

const USAGE = `Usage: bun scripts/try-draw.ts <name> <name> <name>... [--not A:B]... [--leave <name>]

  --not A:B       A and B can't draw each other (both ways). Repeat for more pairs.
  --leave <name>  After the draw, this person drops out: shows how the loop is fixed.`

function fail(message: string): never {
	console.error(`${message}\n\n${USAGE}`)
	process.exit(1)
}

const { values, positionals } = (() => {
	try {
		return parseArgs({
			allowPositionals: true,
			options: {
				not: { type: 'string', multiple: true, default: [] },
				leave: { type: 'string' },
				help: { type: 'boolean', short: 'h' },
			},
		})
	} catch (error) {
		return fail((error as Error).message)
	}
})()
if (values.help) {
	console.log(USAGE)
	process.exit(0)
}

// ─── Names and exclusions ───────────────────────────────────────────────────

const people = positionals.map((n) => n.trim()).filter(Boolean)
if (people.length < MIN_DRAW_PARTICIPANTS)
	fail(`A draw needs at least ${MIN_DRAW_PARTICIPANTS} people, not ${people.length}.`)

// Names are matched ignoring case, so --not ann:bob works; each must be someone in the draw.
const byLowerName = new Map<string, string>()
for (const name of people) {
	if (byLowerName.has(name.toLowerCase()))
		fail(`"${name}" is in the list twice. Everyone in a draw must be different.`)
	byLowerName.set(name.toLowerCase(), name)
}
const person = (raw: string, where: string) =>
	byLowerName.get(raw.trim().toLowerCase()) ??
	fail(`${where}: "${raw}" isn't one of the names (${people.join(', ')}).`)

const excluded = values.not.map((pair) => {
	const parts = pair.split(':')
	if (parts.length !== 2) fail(`--not ${pair}: write a pair as A:B.`)
	const [userA, userB] = parts.map((p) => person(p, `--not ${pair}`))
	if (userA === userB)
		fail(`--not ${pair}: someone can't be excluded from themselves (nobody draws themselves anyway).`)
	return { userA, userB }
})
const allowed = notExcluded(excluded)
const leaver = values.leave === undefined ? undefined : person(values.leave, '--leave')

// ─── Printing and checking a loop ───────────────────────────────────────────

const width = Math.max(...people.map((p) => p.length))
const printLoop = (next: ReadonlyMap<string, string>, changed: ReadonlySet<string> = new Set()) => {
	// In loop order, from the first name given, so it reads as one chain.
	const start = people.find((p) => next.has(p))!
	let giver = start
	do {
		const recipient = next.get(giver)!
		console.log(`  ${giver.padEnd(width)}  →  ${recipient}${changed.has(giver) ? '   (new)' : ''}`)
		giver = recipient
	} while (giver !== start)
}

/** The same rules the database's triggers and the tests hold the draw to. */
function check(next: ReadonlyMap<string, string>, everyone: readonly string[]) {
	const problems: string[] = []
	const recipients = [...next.values()]
	if (next.size !== everyone.length || everyone.some((p) => !next.has(p))) problems.push('not everyone gives a gift')
	if (new Set(recipients).size !== recipients.length || everyone.some((p) => !recipients.includes(p)))
		problems.push('not everyone gets exactly one gift')
	for (const [g, r] of next) if (g === r) problems.push(`${g} drew themselves`)
	for (const [g, r] of next) if (!allowed(g, r)) problems.push(`${g} → ${r} is excluded`)
	let length = 0
	for (let p = everyone[0]; length === 0 || p !== everyone[0]; p = next.get(p)!) if (++length > everyone.length) break
	if (length !== everyone.length)
		problems.push(`it's not one loop (the chain from ${everyone[0]} closes after ${length})`)
	if (problems.length > 0) {
		console.log(`\n✗ Problems:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
		process.exitCode = 1
	} else {
		console.log(`\n✓ One loop through all ${everyone.length}, nobody draws themselves, no exclusion broken.`)
	}
}

// ─── The draw ───────────────────────────────────────────────────────────────

console.log(`${people.length} people: ${people.join(', ')}`)
console.log(
	excluded.length === 0
		? 'No exclusions.'
		: `Can't draw each other: ${excluded.map((e) => `${e.userA} ✕ ${e.userB}`).join(', ')}`
)

const loop: Pair<string>[] | null = drawLoopAvoiding(people, cryptoRandomInt, allowed)
if (!loop) {
	console.log("\n✗ No draw: there's no single loop through everyone that avoids every exclusion.")
	process.exit(2)
}
const next = new Map(loop.map((p) => [p.giver, p.recipient]))
console.log('\nThe draw:')
printLoop(next)
check(next, people)

// ─── Someone drops out ──────────────────────────────────────────────────────

if (leaver !== undefined) {
	const santa = [...next].find(([, r]) => r === leaver)![0]
	const recipient = next.get(leaver)!
	const left = people.filter((p) => p !== leaver)
	console.log(`\n${leaver} drops out. They were buying for ${recipient}; ${santa} was buying for them.`)

	if (left.length < MIN_DRAW_PARTICIPANTS) {
		console.log(
			`\n✗ Draw cancelled: only ${left.length} would be left, and each would know who has them. The party goes back to open.`
		)
	} else if (allowed(santa, recipient)) {
		next.delete(leaver)
		next.set(santa, recipient)
		console.log(`${santa} takes over: they now buy for ${recipient}.\n\nThe loop now:`)
		printLoop(next, new Set([santa]))
		check(next, left)
	} else {
		console.log(`${santa} can't take over: ${santa} ✕ ${recipient} is excluded. Repairing the loop…`)
		next.delete(leaver)
		next.delete(santa)
		const fix = findRepair(next, { santa, recipient }, allowed, cryptoRandomInt)
		if (!fix) {
			console.log(
				'\n✗ Draw cancelled: no single move fixes the loop. The party goes back to open, to draw again.'
			)
		} else {
			const { moved, movedSanta, movedRecipient } = fix
			console.log(
				`${moved} moves into the gap: ${santa} → ${moved} → ${recipient}, and ${movedSanta} → ${movedRecipient}.\n\nThe loop now:`
			)
			next.set(santa, moved)
			next.set(moved, recipient)
			next.set(movedSanta, movedRecipient)
			printLoop(next, new Set([santa, moved, movedSanta]))
			check(next, left)
		}
	}
}
