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
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SITEVERIFY_URL, siteverifyUrl } from './turnstile'

afterEach(() => vi.restoreAllMocks())

describe('siteverifyUrl', () => {
	it("asks Cloudflare when there's no override (production)", () => {
		expect(siteverifyUrl(undefined)).toBe(SITEVERIFY_URL)
		expect(siteverifyUrl('')).toBe(SITEVERIFY_URL)
	})

	it('uses a fake on this machine (end-to-end tests)', () => {
		expect(siteverifyUrl('http://localhost:8789/siteverify')).toBe('http://localhost:8789/siteverify')
		expect(siteverifyUrl('http://127.0.0.1:8789/')).toBe('http://127.0.0.1:8789/')
		expect(siteverifyUrl('http://[::1]:8789/')).toBe('http://[::1]:8789/')
	})

	it('ignores anything else, so a deployed Worker only ever asks Cloudflare', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
		for (const url of [
			'https://example.com/siteverify',
			'http://localhost.example.com/',
			'http://evil.test/?localhost',
			'https://localhost:8789/',
			'not a url',
		]) {
			expect(siteverifyUrl(url), url).toBe(SITEVERIFY_URL)
		}
		expect(warn).toHaveBeenCalledTimes(5)
	})
})
