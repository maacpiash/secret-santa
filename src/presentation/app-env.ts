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
import type { Context } from 'hono'
import type { Auth } from '../infrastructure/auth/create-auth'
import type { Db } from '../infrastructure/data/client'
import type { Mailer } from '../infrastructure/email'

export type SessionUser = Auth['$Infer']['Session']['user']

/** Hono's type parameter for every app and route in this project. */
export type AppEnv = {
	Bindings: CloudflareBindings
	Variables: {
		db: Db
		auth: Auth
		/** Sends after the response (waitUntil), so a slow provider never slows a page. */
		mailer: Mailer
		/** null when not logged in. Set for every request by the `services` middleware. */
		user: SessionUser | null
	}
}

/** For use cases that send email: the database, the mailer, and the site's URL for links. */
export const mailDeps = (c: Context<AppEnv>) => ({ db: c.var.db, mailer: c.var.mailer, baseUrl: c.env.BETTER_AUTH_URL })
