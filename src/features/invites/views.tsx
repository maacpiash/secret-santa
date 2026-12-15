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
import type { MemberRole } from '../../domain/types'
import { Layout } from '../../presentation/views/layout'
import { formatExpiry } from '../../domain/invite-expiry'
import type { InvitesPageData } from './list-invites'
import type { InvitePreview } from './preview-invite'

const ROLE_TEXT: Record<MemberRole, string> = { owner: 'Co-host', guest: 'Guest' }

export type SendNotice = { sent: number; members: number; pending: number; resent: boolean }

// ─── Owners: invite by email ────────────────────────────────────────────────

export function InvitesPage(props: {
	data: InvitesPageData
	notice?: SendNotice
	form?: { emails: string; role: MemberRole; error?: string }
}) {
	const { data, notice } = props
	const back = `/parties/${data.partyId}`
	const open = data.partyStatus === 'open'
	const base = `${back}/invites`
	return (
		<Layout title={`Invites · ${data.partyName}`}>
			<p>
				<a href={back}>← {data.partyName}</a>
			</p>
			<h1>Invite by email</h1>

			{notice && <SendSummary notice={notice} />}

			{open ? (
				<form method="post" action={base}>
					{props.form?.error && <p class="error">{props.form.error}</p>}
					<label>
						Email addresses, one per line
						<textarea name="emails" rows={5} required autofocus>
							{props.form?.emails ?? ''}
						</textarea>
					</label>
					<label>
						Invite as
						<select name="role">
							<option value="guest" selected={props.form?.role !== 'owner'}>
								Guest
							</option>
							<option value="owner" selected={props.form?.role === 'owner'}>
								Co-host (can manage the party)
							</option>
						</select>
					</label>
					<button class="primary" type="submit">
						Send invites
					</button>
					<p class="muted">
						Each person gets their own link. It only works for their address, and they're in as soon as they
						accept.
					</p>
				</form>
			) : (
				<p class="muted">The party is locked, so nobody new can join. Unlock it to send invites.</p>
			)}

			<h2>Waiting for a reply ({data.invites.length})</h2>
			{data.invites.length === 0 ? (
				<p class="muted">No invites waiting.</p>
			) : (
				<ul class="people">
					{data.invites.map((i) => (
						<li>
							<span>
								{i.email}{' '}
								<span class="muted">
									· {ROLE_TEXT[i.role]} ·{' '}
									{i.expired ? 'expired' : `until ${formatExpiry(i.expiresAt)}`}
								</span>
							</span>
							<span class="actions">
								{open && (
									<form method="post" action={`${base}/${i.id}/resend`} class="inline">
										<button type="submit">Resend</button>
									</form>
								)}
								<form method="post" action={`${base}/${i.id}/revoke`} class="inline">
									<button type="submit">Cancel</button>
								</form>
							</span>
						</li>
					))}
				</ul>
			)}
		</Layout>
	)
}

function SendSummary({ notice }: { notice: SendNotice }) {
	if (notice.resent) return <p>Sent again with a new link. The old link no longer works.</p>
	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
	return (
		<p>
			{notice.sent > 0 ? `Sent ${plural(notice.sent, 'invite', 'invites')}.` : 'No new invites sent.'}
			{notice.members > 0 && ` ${plural(notice.members, 'person is', 'people are')} already in the party.`}
			{notice.pending > 0 &&
				` ${plural(notice.pending, 'person already has', 'people already have')} an invite: use Resend below.`}
		</p>
	)
}

// ─── Invitees: /i/:token ────────────────────────────────────────────────────

export function InviteLandingPage(props: { token: string; invite: InvitePreview }) {
	const { invite } = props
	const here = `/i/${props.token}`
	const viewer = invite.viewer
	return (
		<Layout title={`Join ${invite.partyName}`}>
			<h1>{invite.partyName} 🎁</h1>
			<p>
				{invite.inviterName} has invited you to join this Secret Santa{invite.coHost && ' as a co-host'}.
			</p>

			{!viewer ? (
				<>
					<p>
						<a class="button primary" href={`/login?next=${encodeURIComponent(here)}`}>
							Log in or sign up to accept
						</a>
					</p>
					<p class="muted">Use {invite.email}: the invite only works for that address.</p>
				</>
			) : !viewer.emailMatches ? (
				<>
					<p class="error">
						This invite was sent to {invite.email}, but you're logged in as {viewer.email}.
					</p>
					<form method="post" action="/logout">
						<input type="hidden" name="next" value={here} />
						<button type="submit">Log out and use {invite.email}</button>
					</form>
					<p class="muted">To join as {viewer.email} instead, ask the host to invite that address.</p>
				</>
			) : (
				<form method="post" action={here}>
					<button class="primary" type="submit">
						Join the party
					</button>
				</form>
			)}
		</Layout>
	)
}
