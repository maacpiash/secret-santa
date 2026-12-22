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
// What every party route (/parties/:id/…) shares, whichever feature it's in: the party id from the
// URL, and the error pages, where "not found" and "hosts only" read the same everywhere.
import type { Context } from 'hono'
import type { PartyId } from '../domain/types'
import type { AppEnv } from './app-env'
import { MessagePage } from './views/message-page'

type Ctx = Context<AppEnv>

/** Branded at the boundary; an id that isn't a party just fails the use case's checks. */
export const partyIdParam = (c: Ctx) => c.req.param('id') as PartyId

/**
 * An error page. `back`: where "Go back" leads, as a path under the party's page; '' (the default)
 * for the party page itself, null for no link to the party ("Go to my parties").
 */
export type ErrorPage = [status: 403 | 404 | 409 | 410, title: string, message: string, back?: string | null]

/** The refusals of application/require-party-role.ts, the same on every party route. */
const SHARED = {
	party_not_found: [404, 'Party not found', "That party doesn't exist, or you're not in it.", null],
	forbidden: [403, 'Hosts only', "Only the party's hosts can do that."],
} satisfies Record<string, ErrorPage>

export type SharedRefusal = keyof typeof SHARED

/** The page for a party route's refusal: one of the shared ones, or one of the route's own `pages`. */
export function partyError<E extends string>(
	c: Ctx,
	partyId: PartyId,
	error: E | SharedRefusal,
	pages: Record<Exclude<NoInfer<E>, SharedRefusal>, ErrorPage>
) {
	const all: Record<string, ErrorPage> = { ...pages, ...SHARED }
	const [status, title, message, back = ''] = all[error]
	const backTo = back === null ? undefined : `/parties/${partyId}${back}`
	return c.html(<MessagePage title={title} message={message} backTo={backTo} />, status)
}

/** "Party not found", for routes that don't say why (not in it, or it doesn't exist). */
export const partyNotFound = (c: Ctx) => {
	const [status, title, message] = SHARED.party_not_found
	return c.html(<MessagePage title={title} message={message} />, status)
}
