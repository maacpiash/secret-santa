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
// Composition root: the only place that wires features into the app.
import { contextStorage } from 'hono/context-storage'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { csrf } from 'hono/csrf'
import { authRoutes } from './features/auth/routes'
import { drawRoutes } from './features/draw/routes'
import { signUpPolicy } from './features/auth/sign-up-policy'
import { inviteRoutes } from './features/invites/routes'
import { membershipRoutes } from './features/membership/routes'
import { partyRoutes } from './features/parties/routes'
import { platformRoutes } from './features/platform/routes'
import { createMailer } from './infrastructure/email'
import type { AppEnv } from './presentation/app-env'
import { services } from './presentation/middleware'
import { baseSecurityHeaders, contentSecurityPolicy } from './presentation/security-headers'
import { MessagePage } from './presentation/views/message-page'

const MAX_BODY_BYTES = 64 * 1024 // not exported: named exports of a Worker's main module are entrypoints

const app = new Hono<AppEnv>()

// The request, for the layout's header (who's logged in) without every page passing it. Needs nodejs_als.
app.use(contextStorage())
app.use(baseSecurityHeaders) // HSTS, nosniff, Referrer-Policy, Permissions-Policy, ...
app.use(contentSecurityPolicy) // no scripts, styles only from public/; the login page allows Turnstile's
app.use(csrf()) // form POSTs must come from our own origin
// Every form is small: the largest, 50 invite addresses, is about 13 KB. Refused before parsing.
app.use(
	bodyLimit({
		maxSize: MAX_BODY_BYTES,
		onError: (c) =>
			c.html(
				<MessagePage
					title="Too much text"
					message="That form was too big to send. Try sending less at once."
				/>,
				413
			),
	})
)
app.use(
	services({
		mailer: createMailer, // Cloudflare Email Sending; the console locally (EMAIL_TRANSPORT)
		signUpPolicy,
	})
)

// Of Better Auth's own HTTP endpoints, only Google's callback (for signing in and for linking) is
// reachable. Every other flow runs through our routes, which call auth.api.* on the server, so
// endpoints Better Auth adds or renames in an update can't open a way around them. The rest of
// /api/auth/* falls through to a 404.
app.on(['GET', 'POST'], '/api/auth/callback/google', (c) => c.var.auth.handler(c.req.raw))

app.route('/', authRoutes)
app.route('/', partyRoutes)
app.route('/', membershipRoutes)
app.route('/', inviteRoutes)
app.route('/', drawRoutes)
app.route('/', platformRoutes)

export default app
