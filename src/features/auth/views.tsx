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
import { Layout } from '../../presentation/views/layout'
import { MAX_NAME_LENGTH } from './code-form'
import type { DeleteAccountPreview } from './delete-account'

export type LoginPageProps = {
	next: string
	email?: string
	error?: string
	notice?: string
	/** The bot check on the email form. `nonce` must match this response's CSP (turnstileCsp). */
	turnstile: { siteKey: string; nonce: string }
}

export function LoginPage(props: LoginPageProps) {
	return (
		<Layout title="Log in">
			<h1>Secret Santa 🎅</h1>
			{props.notice && (
				<p>
					<strong>{props.notice}</strong>
				</p>
			)}
			{props.error && <p class="error">{props.error}</p>}
			<form method="post" action="/login">
				<input type="hidden" name="next" value={props.next} />
				<label>
					Email
					<input
						type="email"
						name="email"
						value={props.email ?? ''}
						autocomplete="email"
						required
						autofocus
					/>
				</label>
				{/* Turnstile fills in a hidden cf-turnstile-response field; POST /login checks it. */}
				<div class="cf-turnstile" data-sitekey={props.turnstile.siteKey} data-action="login" />
				<noscript>
					<p class="muted">Logging in by email needs JavaScript, for a quick check that you're not a bot.</p>
				</noscript>
				<button class="primary" type="submit">
					Continue
				</button>
			</form>
			<script
				src="https://challenges.cloudflare.com/turnstile/v0/api.js"
				nonce={props.turnstile.nonce}
				async
				defer
			/>

			<p class="divider">or</p>
			<form method="post" action="/auth/google">
				<input type="hidden" name="next" value={props.next} />
				<button type="submit">Continue with Google</button>
			</form>
			<p class="muted">New here? Open your invite or party link first.</p>
		</Layout>
	)
}

export function CodePage(props: { email: string; next: string; error?: string }) {
	return (
		<Layout title="Enter your code">
			<h1>Check your email</h1>
			<p>
				If <strong>{props.email}</strong> can join, we've sent it a 6-digit code. Enter it below in this
				browser.
			</p>
			{props.error && <p class="error">{props.error}</p>}
			<form method="post" action="/login/verify">
				<input type="hidden" name="email" value={props.email} />
				<input type="hidden" name="next" value={props.next} />
				<label>
					Code
					{/* Room for "493 817" or "493-817": the server drops spaces and hyphens (readCode). */}
					<input
						name="otp"
						inputmode="numeric"
						pattern="\s*\d{3}[\s\-]?\d{3}\s*"
						maxlength={12}
						autocomplete="one-time-code"
						required
						autofocus
					/>
				</label>
				<label>
					Your name
					<input name="name" maxlength={MAX_NAME_LENGTH} autocomplete="name" required />
				</label>
				<button class="primary" type="submit">
					Continue
				</button>
			</form>
			<p class="muted">
				Codes expire after 5 minutes. <a href={`/login?next=${encodeURIComponent(props.next)}`}>Start again</a>
			</p>
		</Layout>
	)
}

export function CheckEmailPage(props: { email: string }) {
	return (
		<Layout title="Check your email">
			<h1>Check your email</h1>
			<p>
				We've sent a login link to <strong>{props.email}</strong>. It works once and expires in 15 minutes.
			</p>
		</Layout>
	)
}

/** The magic link lands here. Only the button's POST uses the token, so email scanners can't. */
export function ContinuePage(props: { token: string; next: string }) {
	return (
		<Layout title="Log in">
			<h1>Log in to Secret Santa</h1>
			<form method="post" action="/auth/continue">
				<input type="hidden" name="token" value={props.token} />
				<input type="hidden" name="next" value={props.next} />
				<button class="primary" type="submit">
					Continue
				</button>
			</form>
		</Layout>
	)
}

export function LinkExpiredPage() {
	return (
		<Layout title="Link expired">
			<h1>That link has expired</h1>
			<p>Login links work once and expire after 15 minutes.</p>
			<p>
				<a href="/login">Get a new one</a>
			</p>
		</Layout>
	)
}

export function AccountPage(props: {
	name: string
	email: string
	google: { email: string | null } | null
	/** What deleting would do; null when the account can't be deleted (the platform owner). */
	deletion: DeleteAccountPreview | null
	notice?: string
	error?: string
}) {
	return (
		<Layout title="Your account">
			<p>
				<a href="/">← My parties</a>
			</p>
			<h1>Your account</h1>
			{props.notice && (
				<p>
					<strong>{props.notice}</strong>
				</p>
			)}
			{props.error && <p class="error">{props.error}</p>}
			<dl>
				<dt>Name</dt>
				<dd>{props.name}</dd>
			</dl>

			<h2>Ways to log in</h2>
			<dl>
				<dt>Email</dt>
				<dd>
					{props.email} <span class="muted">· we email you a link</span>
				</dd>
				<dt>Google</dt>
				<dd>
					{props.google ? (props.google.email ? `Linked: ${props.google.email}` : 'Linked') : 'Not linked'}
				</dd>
			</dl>
			{props.google ? (
				<form method="post" action="/account/google/unlink">
					<button type="submit">Unlink Google</button>
				</form>
			) : (
				<>
					<p class="muted">
						Link a Google account to log in here with it too. Its address doesn't have to match{' '}
						{props.email}.
					</p>
					<form method="post" action="/account/google">
						<button type="submit">Link a Google account</button>
					</form>
				</>
			)}

			<h2>Delete account</h2>
			{props.deletion ? (
				<DeleteAccountControl preview={props.deletion} />
			) : (
				<p class="muted">The platform owner's account can't be deleted.</p>
			)}
		</Layout>
	)
}

/**
 * "Delete my account", confirmed in a popover (no JavaScript, like leaving a party). Browsers
 * without the Popover API get a link to the confirmation page instead. Both post to the same route.
 */
function DeleteAccountControl(props: { preview: DeleteAccountPreview }) {
	return (
		<>
			<p>
				<a class="without-popover" href="/account/delete">
					Delete my account
				</a>
				<button type="button" class="link with-popover" popovertarget="delete-dialog">
					Delete my account
				</button>
			</p>
			<dialog id="delete-dialog" popover="auto" aria-labelledby="delete-dialog-title">
				<h2 id="delete-dialog-title">Are you sure?</h2>
				<DeleteAccountDetails preview={props.preview} />
				<DeleteAccountForm />
				<button type="button" popovertarget="delete-dialog" popovertargetaction="hide">
					Keep my account
				</button>
			</dialog>
		</>
	)
}

const STATUS_NOTES = {
	open: '',
	locked: " (locked: you'll be left out of the draw)",
	drawn: ' (already drawn: whoever was buying for you takes over your recipient, or the draw is cancelled if only 2 would be left)',
} as const

function DeleteAccountDetails(props: { preview: DeleteAccountPreview }) {
	const { partiesDeleted, partiesLeft } = props.preview
	return (
		<>
			<p>This deletes your account and can't be undone.</p>
			{partiesDeleted.length > 0 && (
				<>
					<p>These parties will be deleted, for everyone in them:</p>
					<ul>
						{partiesDeleted.map((p) => (
							<li>{p.name}</li>
						))}
					</ul>
				</>
			)}
			{partiesLeft.length > 0 && (
				<>
					<p>You'll be removed from:</p>
					<ul>
						{partiesLeft.map((p) => (
							<li>
								{p.name}
								{STATUS_NOTES[p.status]}
							</li>
						))}
					</ul>
				</>
			)}
		</>
	)
}

function DeleteAccountForm(props: { error?: string }) {
	return (
		<form method="post" action="/account/delete">
			<label>
				Type DELETE to confirm
				<input
					name="confirm"
					required
					pattern="DELETE"
					autocomplete="off"
					autocapitalize="characters"
					spellcheck={false}
				/>
				{props.error && <span class="error">{props.error}</span>}
			</label>
			<button class="primary" type="submit">
				Delete my account
			</button>
		</form>
	)
}

export function DeleteAccountPage(props: { preview: DeleteAccountPreview; error?: string }) {
	return (
		<Layout title="Delete your account">
			<p>
				<a href="/account">← Your account</a>
			</p>
			<h1>Are you sure?</h1>
			<DeleteAccountDetails preview={props.preview} />
			<DeleteAccountForm error={props.error} />
			<p>
				<a href="/account">Keep my account</a>
			</p>
		</Layout>
	)
}
