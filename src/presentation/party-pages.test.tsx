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
// Error pages for party routes: the shared refusals read the same everywhere, and "Go back" leads
// where each page says.
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AppEnv } from './app-env'
import { partyError, partyIdParam, type ErrorPage } from './party-pages'

const PAGES: Record<'party_drawn' | 'gone', ErrorPage> = {
	party_drawn: [409, 'Already drawn', 'Too late to change that.', '/edit'],
	gone: [410, 'Gone', 'Nothing to go back to.', null],
}

const app = new Hono<AppEnv>().get('/parties/:id/:error', c =>
	partyError(c, partyIdParam(c), c.req.param('error') as keyof typeof PAGES | 'party_not_found' | 'forbidden', PAGES)
)
const page = async (error: string) => {
	const res = await app.request(`/parties/p1/${error}`)
	const html = await res.text()
	return {
		status: res.status,
		title: /<h1>(.*?)<\/h1>/.exec(html)?.[1],
		back: /<a href="([^"]*)">(?:Go back|Go to my parties)<\/a>/.exec(html)?.[1],
	}
}

describe('party error pages', () => {
	it('shows "not found" without a link to the party', async () => {
		expect(await page('party_not_found')).toEqual({ status: 404, title: 'Party not found', back: '/' })
	})

	it('shows "hosts only" with a link back to the party', async () => {
		expect(await page('forbidden')).toEqual({ status: 403, title: 'Hosts only', back: '/parties/p1' })
	})

	it("shows the route's own pages, with their own way back", async () => {
		expect(await page('party_drawn')).toEqual({ status: 409, title: 'Already drawn', back: '/parties/p1/edit' })
		expect(await page('gone')).toEqual({ status: 410, title: 'Gone', back: '/' })
	})
})
