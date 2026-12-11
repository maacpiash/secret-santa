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
