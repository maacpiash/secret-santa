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
// Better Auth settings that don't need `env`. Shared by the per-request instance (./index.ts)
// and the schema-generating CLI (scripts/auth-cli.ts), so generated tables always match the app.
import type { BetterAuthOptions } from 'better-auth'
import { emailOTP, magicLink } from 'better-auth/plugins'

export type AuthSenders = {
	sendCode: (args: { email: string; otp: string }) => Promise<void>
	/**
	 * Gets the raw token, not Better Auth's GET URL — we email our own "Continue" page instead.
	 * `next` is where to go after logging in (the callbackURL our login route passed), unvalidated.
	 */
	sendMagicLink: (args: { email: string; token: string; next: string }) => Promise<void>
}

export const noopSenders: AuthSenders = {
	sendCode: async () => {},
	sendMagicLink: async () => {},
}

export function createAuthOptions(senders: AuthSenders) {
	return {
		basePath: '/api/auth',

		// These flows only run through our own routes, which call auth.api.* on the server:
		// the code routes tie a code to the browser that asked for it, and magic links are
		// verified by a POST from our "Continue" page so email scanners can't use them up.
		disabledPaths: [
			'/email-otp/send-verification-otp',
			'/email-otp/check-verification-otp',
			'/email-otp/verify-email',
			'/sign-in/email-otp',
			'/forget-password/email-otp',
			'/email-otp/reset-password',
			'/magic-link/verify',
			// Linking runs through our account page. Better Auth's ID-token variant of this endpoint
			// skips `validateUserInfo`, which refuses Google addresses that have their own account.
			'/link-social',
			// Belt and braces: src/index.tsx only routes Google's callback to Better Auth, but these
			// would be the worst to reopen. The first is 1.7's new name for /forget-password/email-otp
			// (it emails a code to any existing account); the second sets a name of any length or
			// content, skipping our sign-up form; the third would send magic links around our limits.
			'/email-otp/request-password-reset',
			'/update-user',
			'/sign-in/magic-link',
		],

		// Where Better Auth sends OAuth errors that carry no error URL of their own (e.g. a stale
		// state). Its default, /api/auth/error, isn't routed.
		onAPIError: { errorURL: '/login?error=google' },

		user: {
			additionalFields: {
				// 'admin' (platform owner) | 'organiser' | 'user'. input: false = no request can set it.
				role: { type: 'string', required: true, defaultValue: 'user', input: false },
			},
		},

		account: {
			accountLinking: {
				enabled: true,
				// A Google sign-in whose email matches an existing account joins that account, only when
				// Google says the address is verified and the account's own email is verified too.
				// No `trustedProviders`: listing Google there would skip Google's `email_verified` check.
				// A logged-in user can also link a Google account with a *different* address from the
				// account page (e.g. their work email plus a Gmail). Google sign-ins find the account by
				// Google's account id before looking at emails, so both ways land in the same account.
				allowDifferentEmails: true,
				// Email accounts have no `account` row (codes and magic links don't need one), so a
				// linked Google account is often the only row. The email still works after unlinking.
				allowUnlinkingAll: true,
			},
		},

		session: {
			expiresIn: 60 * 60 * 24 * 30, // 30 days, so most friends log in once
			updateAge: 60 * 60 * 24, // refresh the expiry at most once a day
		},

		plugins: [
			emailOTP({
				sendVerificationOTP: ({ email, otp }) => senders.sendCode({ email, otp }),
				otpLength: 6,
				expiresIn: 300,
				allowedAttempts: 3,
				storeOTP: 'hashed',
			}),
			magicLink({
				sendMagicLink: ({ email, token, url }) =>
					senders.sendMagicLink({ email, token, next: new URL(url).searchParams.get('callbackURL') ?? '/' }),
				disableSignUp: true, // only the code flow creates accounts
				expiresIn: 900,
				storeToken: 'hashed',
			}),
		],
	} satisfies BetterAuthOptions
}
