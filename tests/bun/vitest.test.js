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
// `bun test` lands here (bunfig.toml): it can't run our tests itself, as they need workerd, so this
// runs them with Vitest (`bun run test`) and passes or fails with them. Plain JS, so `tsc` (which has
// no Bun types) skips it; vitest.config.ts leaves this folder out.
import { expect, test } from 'bun:test'

test(
	'the whole suite, in workerd (Vitest)',
	() => {
		const run = Bun.spawnSync(['bun', 'run', 'test', '--run'], {
			cwd: `${import.meta.dir}/../..`,
			stdio: ['inherit', 'inherit', 'inherit'],
		})
		expect(run.exitCode).toBe(0)
	},
	10 * 60_000
)
