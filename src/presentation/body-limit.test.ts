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
// Every form is small, so a big body is refused before anything parses it (src/index.tsx).
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

const BASE = 'http://localhost:8787'
const post = (body: string) =>
	exports.default.fetch(
		new Request(`${BASE}/login`, {
			method: 'POST',
			headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
			body,
			redirect: 'manual',
		})
	)

describe('request body limit', () => {
	it('refuses a form body over 64 KB', async () => {
		const res = await post(`email=${'a'.repeat(64 * 1024)}`)
		expect(res.status).toBe(413)
		expect(await res.text()).toContain('too big')
	})

	it('lets an ordinary form through', async () => {
		const res = await post('email=not-an-address')
		expect(res.status).toBe(400) // reached the route: "Enter a valid email address."
	})
})
