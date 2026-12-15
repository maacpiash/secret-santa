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
/// <reference types="vite/client" />
// The Trix the editor page serves (public/vendor/trix/, not in git) is exactly the version
// package.json pins: `bun install` copies it there (scripts/vendor-trix.ts). Vite reads both files
// as text when it builds the test, so this runs in workerd like the other tests.
import { describe, expect, it } from 'vitest'
import served from '../public/vendor/trix/trix.umd.min.js?raw'
import servedLicense from '../public/vendor/trix/LICENSE?raw'
import packaged from '../node_modules/trix/dist/trix.umd.min.js?raw'
import packagedLicense from '../node_modules/trix/LICENSE?raw'
import pkg from '../package.json'

describe('the vendored Trix', () => {
	it('is the pinned version, byte for byte', () => {
		expect(pkg.devDependencies.trix).toMatch(/^\d+\.\d+\.\d+$/) // exact, so an install can't move it
		expect(served).toContain(`Trix ${pkg.devDependencies.trix}`)
		expect(served === packaged, 'run `bun install`, or `bun run vendor:trix`').toBe(true)
		expect(servedLicense).toBe(packagedLicense)
	})
})
