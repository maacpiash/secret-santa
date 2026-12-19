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
// The per-request Better Auth instance. On Workers, `env` only exists inside a request,
// so it's built by middleware for each request — never at module level.
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'
import { personName } from '../../domain/text'
import * as authSchema from '../data/auth-schema'
import { emails, sendAfterResponse, type Email, type Mailer } from '../email'
import { logEvent } from '../log'
import { sha256Hex } from '../security/tokens'
import { createAuthOptions } from './options'

/** What auth needs from the Worker's env. CloudflareBindings satisfies this. */
export interface AuthEnv {
	DB: D1Database
	BETTER_AUTH_URL: string
	BETTER_AUTH_SECRET: string
	GOOGLE_CLIENT_ID: string
	GOOGLE_CLIENT_SECRET: string
	PLATFORM_OWNER_EMAIL: string
}

/**
 * Decides whether a brand-new account may be created. Runs for every sign-up path
 * (email code and Google) with the headers of the request creating the account,
 * so it can read cookies. The platform owner is always allowed and never reaches this.
 */
/** Why a new account was refused, for the log: no way in, or an invite opened for another address. */
export type SignUpRefusal = 'not_invited' | 'not_invited_address'
/** May this address create an account? `true`, or why not. */
export type SignUpPolicy = (args: { email: string; headers: Headers }) => Promise<true | SignUpRefusal>

export type AuthDeps = {
	ctx: Pick<ExecutionContext, 'waitUntil'>
	mailer: Mailer
	canSignUp: SignUpPolicy
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase()

/** Linking error code: the Google account's address belongs to a different account here. */
export const GOOGLE_EMAIL_HAS_ACCOUNT = 'google_email_has_account'

export function createAuth(env: AuthEnv, deps: AuthDeps) {
	return createAuthWithDb(drizzle(env.DB), env, deps)
}

/** Split out so tests can pass a different SQLite driver. */
export function createAuthWithDb(
	db: BaseSQLiteDatabase<'sync' | 'async', unknown>,
	env: Omit<AuthEnv, 'DB'>,
	{ ctx, mailer, canSignUp }: AuthDeps
) {
	const baseURL = env.BETTER_AUTH_URL
	const platformOwnerEmail = normalizeEmail(env.PLATFORM_OWNER_EMAIL)

	// Send after the response, so response time doesn't reveal whether an email was sent.
	const later = sendAfterResponse(mailer, ctx)
	const sendLater = (email: Email) => later.send(email)

	const options = createAuthOptions({
		sendCode: async ({ email, otp }) => sendLater(emails.code(email, otp)),
		sendMagicLink: async ({ email, token, next }) => {
			const url = new URL('/auth/continue', baseURL)
			url.searchParams.set('token', token)
			if (next !== '/') url.searchParams.set('next', next) // validated again with safeNext() on arrival
			return sendLater(emails.magicLink(email, url.toString()))
		},
	})

	return betterAuth({
		...options,
		baseURL,
		secret: env.BETTER_AUTH_SECRET,
		trustedOrigins: [baseURL],
		database: drizzleAdapter(db, { provider: 'sqlite', schema: authSchema }),

		user: {
			...options.user,
			// Refuse to link a Google account whose address is another account's email. Otherwise
			// that address would open one account through Google and another through the email box.
			// Runs on every link (Better Auth's `link-account` action); for links made by matching
			// emails, the owner is the same user, so they pass.
			validateUserInfo: async ({ user: info, source }) => {
				if (source.action !== 'link-account' || !info.email || !info.id) return
				const owner = await db
					.select({ id: authSchema.user.id })
					.from(authSchema.user)
					.where(eq(authSchema.user.email, normalizeEmail(info.email)))
					.get()
				if (owner && owner.id !== info.id) {
					return { error: GOOGLE_EMAIL_HAS_ACCOUNT } // the account page has the explanation
				}
			},
		},

		socialProviders: {
			google: {
				clientId: env.GOOGLE_CLIENT_ID,
				clientSecret: env.GOOGLE_CLIENT_SECRET,
				prompt: 'select_account', // let friends pick which Google account
			},
		},

		advanced: {
			useSecureCookies: baseURL.startsWith('https://'),
			// Cloudflare sets this; X-Forwarded-For (the default) is whatever the client sends.
			ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
		},

		databaseHooks: {
			user: {
				create: {
					// Runs for every new account: email code or Google.
					before: async (user, hookCtx) => {
						// Codes verify the address before the account exists. A Google account whose address
						// Google hasn't verified could belong to anyone, e.g. someone using a share link to
						// sign up as a friend's address before the friend does.
						if (user.emailVerified !== true) {
							logEvent('signup.refused', {
								reason: 'unverified_email',
								via: hookCtx?.path,
								addressHash: await sha256Hex(normalizeEmail(user.email)),
							})
							return false
						}
						const email = normalizeEmail(user.email)
						// Only a confirmed inbox can become platform owner. The unique index in the
						// invariants migration stops a second one regardless.
						const isPlatformOwner = user.emailVerified === true && email === platformOwnerEmail
						// Browser requests (Google callback) carry `request`; server-side auth.api calls carry `headers`.
						const headers = new Headers(hookCtx?.request?.headers ?? hookCtx?.headers ?? undefined)
						const verdict = isPlatformOwner || (await canSignUp({ email, headers }))
						if (verdict !== true) {
							logEvent('signup.refused', {
								reason: verdict,
								via: hookCtx?.path,
								addressHash: await sha256Hex(email),
							})
							return false // Better Auth aborts the sign-up
						}
						// Google's name gets the same cleaning as a typed one (code sign-ups are already clean).
						const name = personName(user.name ?? '') || email.split('@')[0]
						return { data: { ...user, email, name, role: isPlatformOwner ? 'admin' : 'user' } }
					},
					after: async (user, hookCtx) => {
						logEvent('signup.succeeded', { userId: user.id, via: hookCtx?.path })
					},
				},
			},
			// Every login, however it happened: `via` is Better Auth's endpoint (email code, magic link, Google).
			session: {
				create: {
					after: async (session, hookCtx) => {
						logEvent('login.succeeded', { userId: session.userId, via: hookCtx?.path })
					},
				},
			},
			account: {
				create: {
					after: async (account, hookCtx) => {
						logEvent('account.google_added', {
							userId: account.userId,
							provider: account.providerId,
							via: hookCtx?.path,
						})
					},
				},
			},
		},
	})
}

export type Auth = ReturnType<typeof createAuth>
