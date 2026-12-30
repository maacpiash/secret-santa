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
// The join cookie as the sign-up hook reads it, from the request's headers alone.
import { serializeSigned } from 'hono/utils/cookie'
import { describe, expect, it } from 'vitest'
import { readJoinContext } from './cookies'

const SECRET = 'a-cookie-secret'

/** A `Cookie` header holding `name`, signed with SECRET as the app signs its own. */
const signed = async (name: string, value: string) =>
	(await serializeSigned(name, value, SECRET, { path: '/', secure: true })).split(';')[0]

describe('readJoinContext', () => {
	const join = JSON.stringify({ kind: 'link', token: 'tok' })

	it('reads the __Host- cookie on https, and the plain one on http', async () => {
		const https = new Headers({ cookie: await signed('__Host-join', join) })
		expect(await readJoinContext(https, 'https://santa.example.test/api/auth/x', SECRET)).toEqual({
			kind: 'link',
			token: 'tok',
		})
		expect(await readJoinContext(https, 'http://localhost:8787/api/auth/x', SECRET)).toBeNull()
		const http = new Headers({ cookie: await signed('join', join) })
		expect(await readJoinContext(http, 'http://localhost:8787/api/auth/x', SECRET)).toEqual({
			kind: 'link',
			token: 'tok',
		})
	})

	it('is null without cookies, or for a signed value of the wrong shape', async () => {
		const url = 'http://localhost:8787/api/auth/x'
		expect(await readJoinContext(new Headers(), url, SECRET)).toBeNull()
		for (const value of [
			'5',
			'null',
			'{"kind":"link"}',
			'{"kind":"other","token":"tok"}',
			'{"kind":"invite","token":5}',
		])
			expect(
				await readJoinContext(new Headers({ cookie: await signed('join', value) }), url, SECRET),
				value
			).toBeNull()
	})
})
