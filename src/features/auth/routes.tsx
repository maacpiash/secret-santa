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
import { Hono, type Context } from 'hono'
import { GOOGLE_EMAIL_HAS_ACCOUNT, normalizeEmail } from '../../infrastructure/auth/create-auth'
import { TURNSTILE_FIELD, verifyTurnstile } from '../../infrastructure/security/turnstile'
import { mailDeps, type AppEnv } from '../../presentation/app-env'
import {
	bindCodeToBrowser,
	clearCodeBinding,
	getCodeBinding,
	getJoinContext,
	clearLinkSentTo,
	getLinkSentTo,
	rememberLinkSentTo,
} from '../../presentation/cookies'
import { addressHash, audit, auditDropOut, auditRefusal } from '../../presentation/audit'
import { formString, forwardCookies, looksLikeEmail, safeNext } from '../../presentation/http'
import { currentActor, requireUser } from '../../presentation/middleware'
import { limitLoginsByIp, underLimit } from '../../presentation/rate-limit'
import { newNonce, turnstileCsp } from '../../presentation/security-headers'
import { MessagePage } from '../../presentation/views/message-page'
import { readCode, readName } from './code-form'
import { deleteAccount, previewDeleteAccount } from './delete-account'
import { findInviteMismatch } from './find-invite-mismatch'
import { claimLoginEmail } from './login-email-cap'
import { findGoogleAccount } from './google-account'
import { invitedAddress } from './sign-up-eligibility'
import { startLogin } from './start-login'
import {
	AccountPage,
	CheckEmailPage,
	DeleteAccountPage,
	CodePage,
	ContinuePage,
	LinkExpiredPage,
	LoginPage,
	type LoginPageProps,
} from './views'

const GOOGLE_ERROR =
	"That Google account isn't linked to an account here, and can't sign up without an invite. " +
	'If you already have an account with a different email, log in with that email, then link Google from "Your account".'

// Someone opened an invite in this browser, then tried another address (find-invite-mismatch.ts).
// Naming the invited address gives nothing away: the invite page already showed it to them.
const typedNotInvited = (invited: string, typed: string) =>
	`Your invite is for ${invited}, so codes only go to that address: enter it below. ` +
	`To use ${typed} instead, ask whoever invited you to invite that address.`
const googleNotInvited = (invited: string) =>
	`Your invite is for ${invited}, so only that address can sign up: enter it below, or continue with a Google account ` +
	'that uses it. To use a different address, ask whoever invited you to invite that one instead.'

// Shown on the account page after `?google=…` (ours) or `?error=…` (ours, or Better Auth's OAuth error codes).
const ACCOUNT_NOTICES: Record<string, string> = {
	linked: 'Google is linked. You can log in with either your email or Google.',
	unlinked: 'Google is unlinked. You can still log in with your email.',
}
const ACCOUNT_ERRORS: Record<string, string> = {
	account_already_linked_to_different_user:
		'That Google account already logs in to a different account here. Log in to that account with Google, ' +
		'unlink Google (or delete the account) on its "Your account" page, then log back in here and link it.',
	[GOOGLE_EMAIL_HAS_ACCOUNT]:
		"That Google account's address already has its own account here. To use Google with this account, log in " +
		'to the other one with that address, delete it on its "Your account" page, then log back in here and link Google.',
	not_fresh: 'For safety, unlinking needs a recent login. Log out, log back in, then try again.',
	unlink_failed: "Google couldn't be unlinked. Please try again.",
}
const LINK_FAILED = "Google wasn't linked. Please try again."

// Shown on the code page after `?error=…` (POST /login/verify redirects back with one).
const CODE_ERRORS = {
	incomplete: 'Enter the 6-digit code and your name.',
	wrong: "That code didn't work. Check it, or start again for a new one.",
} as const satisfies Record<string, string>
const CODE_GONE =
	'Codes last 5 minutes and only work in the browser that asked for them. Enter your email to get a new one.'

const codePage = (next: string, error?: keyof typeof CODE_ERRORS) =>
	`/login/code?next=${encodeURIComponent(next)}${error ? `&error=${error}` : ''}`

/** The message `table` has for `key` from the query, if `key` is one of its own (`?error=constructor` isn't). */
const messageFor = (table: Record<string, string>, key: string | undefined) =>
	key !== undefined && Object.hasOwn(table, key) ? table[key] : undefined

export const authRoutes = new Hono<AppEnv>()

/**
 * Every response showing the login form goes through here: the form carries the Turnstile widget,
 * so the response gets the policy that allows Turnstile's script, with the nonce on its tag.
 */
function loginPage(c: Context<AppEnv>, props: Omit<LoginPageProps, 'turnstile'>, status: 200 | 400 | 403 | 429 = 200) {
	const nonce = newNonce()
	c.header('Content-Security-Policy', turnstileCsp(nonce))
	return c.html(<LoginPage {...props} turnstile={{ siteKey: c.env.TURNSTILE_SITE_KEY, nonce }} />, status)
}

// Every login form counts towards one per-IP budget (rate-limit.tsx).
for (const path of ['/login', '/login/verify', '/auth/continue', '/auth/google']) authRoutes.use(path, limitLoginsByIp)

authRoutes.get('/login', async c => {
	const next = safeNext(c.req.query('next'))
	if (c.var.user) return c.redirect(next)
	const notice = c.req.query('deleted') ? 'Your account has been deleted.' : undefined
	let error = c.req.query('code') === 'gone' ? CODE_GONE : undefined
	if (c.req.query('error')) {
		// Google didn't log them in. With a live invite open in this browser, the likely reason is
		// that the Google account's address isn't the invited one.
		const invited = await invitedAddress(c.var.db, await getJoinContext(c))
		error = invited ? googleNotInvited(invited) : GOOGLE_ERROR
	}
	return loginPage(c, { next, notice, error })
})

// Step 1: email → magic link (existing account) or code (new account, if allowed).
authRoutes.post('/login', async c => {
	const form = await c.req.parseBody()
	const next = safeNext(form.next)
	const email = formString(form.email)
	if (!looksLikeEmail(email)) return loginPage(c, { next, email, error: 'Enter a valid email address.' }, 400)
	// The bot check comes before the per-address limit, so a bot can't use up someone's login emails.
	const human = await verifyTurnstile({
		secret: c.env.TURNSTILE_SECRET,
		token: formString(form[TURNSTILE_FIELD]),
		remoteIp: c.req.header('cf-connecting-ip'),
		hostname: new URL(c.env.BETTER_AUTH_URL).hostname, // so production never accepts a localhost token
		action: 'login',
		siteverifyOverride: c.env.TURNSTILE_SITEVERIFY_URL,
	})
	if (!human) {
		auditRefusal(c, 'login.refused', { reason: 'bot_check', addressHash: await addressHash(email) })
		const error =
			"We couldn't confirm you're not a bot. Wait for the check above the button to finish, then try again."
		return loginPage(c, { next, email, error }, 403)
	}
	// Opened an invite, then typed another address with no account: say so, instead of a code page
	// for a code that never comes. Before both limits: nothing is sent, so nothing is counted.
	const invited = await findInviteMismatch(
		{ db: c.var.db, platformOwnerEmail: c.env.PLATFORM_OWNER_EMAIL },
		{ email, join: await getJoinContext(c) }
	)
	if (invited) {
		auditRefusal(c, 'login.refused', { reason: 'not_invited_address', addressHash: await addressHash(email) })
		return loginPage(c, { next, email, error: typedNotInvited(invited, normalizeEmail(email)) }, 400)
	}
	// Each address gets a few login emails a minute, whoever asks, so nobody can flood a friend's inbox.
	if (!(await underLimit(c, 'LOGIN_EMAIL_LIMITER', normalizeEmail(email)))) {
		c.header('Retry-After', '60')
		return loginPage(
			c,
			{ next, email, error: 'Too many login emails for that address. Wait a minute, then try again.' },
			429
		)
	}
	// And a few a day (login-email-cap.ts): counted whether or not an email goes out, so hitting
	// the cap doesn't reveal whether the address has an account.
	if (!(await claimLoginEmail({ db: c.var.db }, email))) {
		auditRefusal(c, 'login.refused', { reason: 'daily_cap', addressHash: await addressHash(email) })
		const error = 'Too many login emails for that address today. Try again tomorrow, or continue with Google.'
		return loginPage(c, { next, email, error }, 429)
	}

	const result = await startLogin(
		{ db: c.var.db, auth: c.var.auth, platformOwnerEmail: c.env.PLATFORM_OWNER_EMAIL, headers: c.req.raw.headers },
		{ email, join: await getJoinContext(c), next }
	)
	// `method` says magic link (has an account) or code (new: sent only if allowed to sign up).
	audit(c, 'login.email_requested', { method: result.method, addressHash: await addressHash(email) })
	// Both answers redirect to a page the browser can reload: refreshing this response would post
	// the form again, and send (and count) another email.
	if (result.method === 'magic-link') {
		await rememberLinkSentTo(c, result.email)
		return c.redirect('/login/sent', 303)
	}
	await bindCodeToBrowser(c, result.email)
	return c.redirect(codePage(next), 303)
})

authRoutes.get('/login/sent', async c => {
	if (c.var.user) return c.redirect('/')
	const email = await getLinkSentTo(c)
	return email ? c.html(<CheckEmailPage email={email} />) : c.redirect('/login')
})

// The address comes from the code cookie, so the page only ever shows this browser's own request.
authRoutes.get('/login/code', async c => {
	const next = safeNext(c.req.query('next'))
	if (c.var.user) return c.redirect(next)
	const email = await getCodeBinding(c)
	if (!email) return c.redirect(`/login?code=gone&next=${encodeURIComponent(next)}`)
	return c.html(<CodePage email={email} next={next} error={messageFor(CODE_ERRORS, c.req.query('error'))} />)
})

// Step 2 (new accounts): code + name, only from the browser that asked for the code.
authRoutes.post('/login/verify', async c => {
	const form = await c.req.parseBody()
	const next = safeNext(form.next)
	const email = normalizeEmail(formString(form.email))
	const otp = readCode(formString(form.otp))
	const name = readName(formString(form.name))

	if ((await getCodeBinding(c)) !== email) {
		auditRefusal(c, 'login.code_failed', { reason: 'other_browser', addressHash: await addressHash(email) })
		return loginPage(c, { next, email, error: 'Please start again in this browser to get a new code.' }, 400)
	}
	// Mistakes go back to the code page by redirect, so refreshing it doesn't try the code again
	// (each code allows 3 tries).
	if (!/^\d{6}$/.test(otp) || !name) return c.redirect(codePage(next, 'incomplete'), 303)

	const res = await c.var.auth.api
		.signInEmailOTP({ body: { email, otp, name }, headers: c.req.raw.headers, asResponse: true })
		.catch(() => null)
	if (!res?.ok) {
		auditRefusal(c, 'login.code_failed', { reason: 'wrong_code', addressHash: await addressHash(email) })
		return c.redirect(codePage(next, 'wrong'), 303)
	}

	clearCodeBinding(c)
	forwardCookies(res, c)
	return c.redirect(next, 303)
})

// Magic link landing page: GET only shows a button, so scanners opening the link don't use it up.
authRoutes.get('/auth/continue', c => {
	const token = c.req.query('token')
	return token ? c.html(<ContinuePage token={token} next={safeNext(c.req.query('next'))} />) : c.redirect('/login')
})

authRoutes.post('/auth/continue', async c => {
	const form = await c.req.parseBody()
	const token = formString(form.token)
	const res = token
		? await c.var.auth.api
				.magicLinkVerify({ query: { token }, headers: c.req.raw.headers, asResponse: true })
				.catch(() => null)
		: null
	const signedIn = res?.headers.getSetCookie().some(cookie => cookie.includes('session_token='))
	if (!res || !signedIn) {
		auditRefusal(c, 'login.link_failed')
		return c.html(<LinkExpiredPage />, 400)
	}

	forwardCookies(res, c)
	clearLinkSentTo(c) // logged in: the "we've sent a login link" page has done its job
	return c.redirect(safeNext(form.next), 303)
})

authRoutes.post('/auth/google', async c => {
	const next = safeNext((await c.req.parseBody()).next)
	const res = await c.var.auth.api.signInSocial({
		// `next` survives a refusal too, so logging in the right way afterwards still lands there.
		body: {
			provider: 'google',
			callbackURL: next,
			errorCallbackURL: `/login?error=google&next=${encodeURIComponent(next)}`,
		},
		headers: c.req.raw.headers,
		asResponse: true,
	})
	const { url } = await res.json<{ url: string }>()
	forwardCookies(res, c) // OAuth state cookie
	return c.redirect(url, 303)
})

// ─── Your account: ways to log in ─────────────────────────────────────────────

authRoutes.get('/account', requireUser, async c => {
	const user = c.var.user!
	const actor = currentActor(c)
	const google = await findGoogleAccount(c.var.db, actor.id)
	const deletion = actor.role === 'admin' ? null : await previewDeleteAccount({ db: c.var.db }, actor)
	const error = c.req.query('error')
	return c.html(
		<AccountPage
			name={user.name}
			email={user.email}
			google={google}
			deletion={deletion}
			notice={messageFor(ACCOUNT_NOTICES, c.req.query('google'))}
			error={error ? (messageFor(ACCOUNT_ERRORS, error) ?? LINK_FAILED) : undefined}
		/>
	)
})

// Links a Google account (any address) to the logged-in user. Better Auth checks on the way back
// that the same session is still live, and refuses a Google account that belongs to someone else.
authRoutes.post('/account/google', requireUser, async c => {
	const res = await c.var.auth.api
		.linkSocialAccount({
			body: { provider: 'google', callbackURL: '/account?google=linked', errorCallbackURL: '/account' },
			headers: c.req.raw.headers,
			asResponse: true,
		})
		.catch(() => null)
	if (!res?.ok) return c.redirect('/account?error=link_failed', 303)
	const { url } = await res.json<{ url: string }>()
	forwardCookies(res, c) // OAuth state cookie
	return c.redirect(url, 303)
})

authRoutes.post('/account/google/unlink', requireUser, async c => {
	const google = await findGoogleAccount(c.var.db, currentActor(c).id)
	if (!google) return c.redirect('/account', 303)
	const res = await c.var.auth.api
		.unlinkAccount({ body: { accountId: google.rowId }, headers: c.req.raw.headers, asResponse: true })
		.catch(() => null)
	if (res?.ok) {
		audit(c, 'account.google_unlinked')
		return c.redirect('/account?google=unlinked', 303)
	}
	// Better Auth wants a session from the last day for this (`freshAge`).
	const code = res ? ((await res.json<{ code?: string }>().catch(() => null))?.code ?? '') : ''
	return c.redirect(`/account?error=${code === 'SESSION_NOT_FRESH' ? 'not_fresh' : 'unlink_failed'}`, 303)
})

// ─── Deleting your account ──────────────────────────────────────────────────

// Better Auth's default `session.freshAge`: what it asks of its own sensitive actions, like unlinking.
const FRESH_SESSION_MS = 24 * 60 * 60 * 1000
async function hasRecentLogin(c: Context<AppEnv>) {
	const current = await c.var.auth.api.getSession({ headers: c.req.raw.headers })
	return !!current && Date.now() - new Date(current.session.createdAt).getTime() < FRESH_SESSION_MS
}

const PLATFORM_OWNER_KEPT = (c: Context<AppEnv>) =>
	c.html(
		<MessagePage
			title="Can't delete this account"
			message="The platform owner's account can't be deleted."
			backTo="/account"
		/>,
		403
	)

// The confirmation as a page: for browsers without popovers, and to show errors.
authRoutes.get('/account/delete', requireUser, async c => {
	const actor = currentActor(c)
	if (actor.role === 'admin') return PLATFORM_OWNER_KEPT(c)
	return c.html(<DeleteAccountPage preview={await previewDeleteAccount({ db: c.var.db }, actor)} />)
})

authRoutes.post('/account/delete', requireUser, async c => {
	const actor = currentActor(c)
	if (actor.role === 'admin') return PLATFORM_OWNER_KEPT(c)
	const again = async (error: string, status: 400 | 403) =>
		c.html(
			<DeleteAccountPage preview={await previewDeleteAccount({ db: c.var.db }, actor)} error={error} />,
			status
		)

	if (formString((await c.req.parseBody()).confirm) !== 'DELETE')
		return again('Type DELETE, in capitals, to confirm.', 400)
	if (!(await hasRecentLogin(c)))
		return again('For safety, this needs a recent login. Log out, log back in, then try again.', 403)

	const result = await deleteAccount(mailDeps(c), actor)
	if (!result.ok) return PLATFORM_OWNER_KEPT(c)
	audit(c, 'account.deleted')
	for (const dropOut of result.value.dropOuts) auditDropOut(c, dropOut)

	// The session row went with the user; this clears the cookie.
	const res = await c.var.auth.api.signOut({ headers: c.req.raw.headers, asResponse: true }).catch(() => null)
	if (res) forwardCookies(res, c)
	return c.redirect('/login?deleted=1', 303)
})

authRoutes.post('/logout', async c => {
	const next = safeNext((await c.req.parseBody()).next, '')
	if (c.var.user) audit(c, 'logout')
	const res = await c.var.auth.api.signOut({ headers: c.req.raw.headers, asResponse: true })
	forwardCookies(res, c)
	// `next`: e.g. an invite opened while logged in as someone else; log in again, then go back to it.
	return c.redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login', 303)
})
