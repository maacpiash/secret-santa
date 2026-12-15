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
// Makes .claude/skills a link to .agents/skills, so Claude Code finds the same skills as agents
// that read .agents/. The skills live in .agents/skills; .claude/skills only points there. Safe to
// run again: a link that's already right is left alone. To run it:
//
//   bun run link:skills
//
// It never deletes anything with files in it: if .claude/skills is a folder of its own, move its
// skills into .agents/skills first. Never imported by the Worker.
import { lstatSync, mkdirSync, readdirSync, readlinkSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const target = join(root, '.agents/skills')
const link = join(root, '.claude/skills')
const show = (path: string) => relative(root, path)

mkdirSync(target, { recursive: true })
mkdirSync(dirname(link), { recursive: true })

const existing = lstatSync(link, { throwIfNoEntry: false })
if (existing?.isSymbolicLink()) {
	if (resolve(dirname(link), readlinkSync(link)) === target) {
		console.log(`${show(link)} already links to ${show(target)}`)
		process.exit(0)
	}
	rmSync(link)
} else if (existing?.isDirectory() && readdirSync(link).length === 0) {
	rmSync(link, { recursive: true })
} else if (existing) {
	console.error(
		`${show(link)} already exists and isn't an empty folder: move its skills into ${show(target)}, then run this again.`
	)
	process.exit(1)
}

// A relative link keeps working wherever the repository is cloned. Windows needs a junction
// (no admin rights or developer mode), and a junction must hold an absolute path.
if (process.platform === 'win32') symlinkSync(target, link, 'junction')
else symlinkSync(relative(dirname(link), target), link, 'dir')
console.log(`Linked ${show(link)} to ${show(target)}`)
