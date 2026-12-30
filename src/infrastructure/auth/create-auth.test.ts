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
// The sign-up hook cleans every new account's name, however the account was made (a code
// sign-up's name is cleaned by the form too; Google's comes straight from Google).
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { sessionCookie, testDb } from '../../../tests/fixtures'
import { user } from '../data/auth-schema'

describe('sign-up hook', () => {
	const db = testDb()
	const nameOf = async (email: string) =>
		(await db.select({ name: user.name }).from(user).where(eq(user.email, email)).get())?.name

	it('puts the name on one line, without bidi overrides, at most 60 characters', async () => {
		const email = `name-${crypto.randomUUID()}@example.test`
		await sessionCookie(email, ` Ann\r\nLee\u202E ${'x'.repeat(100)}`)
		expect(await nameOf(email)).toBe(`Ann Lee ${'x'.repeat(52)}`)
	})

	it('falls back to the start of the address when nothing is left of the name', async () => {
		const local = `blank-${crypto.randomUUID()}`
		await sessionCookie(`${local}@example.test`, '\u202E \n')
		expect(await nameOf(`${local}@example.test`)).toBe(local)
	})

	it("makes the platform owner's address the platform owner, however it's typed", async () => {
		await sessionCookie('Owner@Example.test', 'Pat Platform') // PLATFORM_OWNER_EMAIL in vitest.config.ts
		expect(
			(await db.select({ role: user.role }).from(user).where(eq(user.email, 'owner@example.test')).get())?.role
		).toBe('admin')
	})
})
