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
import { formatExpiry } from '../../domain/invite-expiry'
import type { IsoDate, PartyStatus } from '../../domain/types'
import { Layout } from '../../presentation/views/layout'
import type { OrganisersPageData } from './list-organisers'
import type { PlatformOverview, PartySummary } from './platform-overview'
import type { OrganiserInvitePreview } from './preview-organiser-invite'

const STATUS_LABELS: Record<PartyStatus, string> = { open: 'Open', locked: 'Locked', drawn: 'Drawn' }

/** A swap date ('2026-12-20') as "Sun 20 Dec 2026". It has no time zone, so it's read as UTC. */
const formatDate = (date: IsoDate) =>
	new Intl.DateTimeFormat('en-AU', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'UTC',
	}).format(new Date(`${date}T00:00:00Z`))

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function PlatformNav(props: { here: 'overview' | 'organisers' }) {
	return (
		<p>
			<a href="/">← My parties</a>
			{' · '}
			{props.here === 'overview' ? (
				<a href="/platform/organisers">Organisers</a>
			) : (
				<a href="/platform">All parties</a>
			)}
		</p>
	)
}

// ─── Overview: /platform ────────────────────────────────────────────────────

export function OverviewPage({ data }: { data: PlatformOverview }) {
	const byStatus = (status: PartyStatus) => data.parties.filter(p => p.status === status).length
	return (
		<Layout title="Platform">
			<PlatformNav here="overview" />
			<h1>All parties</h1>
			<p class="muted">
				{plural(data.parties.length, 'party', 'parties')} ({byStatus('open')} open, {byStatus('locked')} locked,{' '}
				{byStatus('drawn')} drawn) ·{' '}
				<a href="/platform/organisers">{plural(data.organisers, 'organiser', 'organisers')}</a>
			</p>
			<p class="muted">Who drew whom isn't shown here, or anywhere else, so nobody can spoil it by looking.</p>
			{data.parties.length === 0 ? (
				<p class="muted">No parties yet.</p>
			) : (
				<ul class="cards">
					{data.parties.map(p => (
						<li>
							<PartyCard party={p} />
						</li>
					))}
				</ul>
			)}
		</Layout>
	)
}

function PartyCard({ party: p }: { party: PartySummary }) {
	const body = (
		<>
			<strong>{p.name}</strong>
			<span class="muted">
				{STATUS_LABELS[p.status]}
				{p.swapDate && ` · ${formatDate(p.swapDate)}`} · {plural(p.members, 'member', 'members')}, {p.inDraw} in
				the draw
				{p.pending > 0 && `, ${p.pending} waiting for approval`}
			</span>
			<span class="muted email-address">
				{p.hosts.length === 0
					? 'No hosts'
					: `Hosted by ${p.hosts.map(h => `${h.name} (${h.email})`).join(', ')}`}
			</span>
		</>
	)
	// Only parties the platform owner is in open for them; the rest are listed, not opened.
	return p.viewerIsMember ? <a href={`/parties/${p.id}`}>{body}</a> : <div class="card">{body}</div>
}

// ─── Organisers: /platform/organisers ──────────────────────────────────────

/** What the last action did, from our own redirect (an allowlist; anything else shows nothing). */
export const ORGANISER_NOTICES = {
	invited: 'Invite sent. It works for that address only, for 14 days.',
	already_organiser: 'That person can already create parties.',
	already_invited: 'That address already has an invite: use Resend below.',
	resent: 'Sent again with a new link. The old link no longer works.',
	revoked: 'Invite cancelled. Its link no longer works.',
	removed: "Done. They can't create new parties now, and still host the ones they have.",
} as const
export type OrganiserNotice = keyof typeof ORGANISER_NOTICES

export function OrganisersPage(props: {
	data: OrganisersPageData
	notice?: OrganiserNotice
	form?: { email: string; error: string }
}) {
	const { data } = props
	return (
		<Layout title="Organisers">
			<PlatformNav here="organisers" />
			<h1>Organisers</h1>
			<p class="muted">Organisers can create parties. Everyone else can only join the ones they're invited to.</p>
			{props.notice && <p>{ORGANISER_NOTICES[props.notice]}</p>}

			<form method="post" action="/platform/organisers/invite">
				{props.form && <p class="error">{props.form.error}</p>}
				<label>
					Invite an organiser by email
					<input
						type="email"
						name="email"
						value={props.form?.email ?? ''}
						required
						autocapitalize="none"
						spellcheck={false}
					/>
				</label>
				<button class="primary" type="submit">
					Send invite
				</button>
			</form>

			<h2>Organisers ({data.organisers.length})</h2>
			{data.organisers.length === 0 ? (
				<p class="muted">No organisers yet.</p>
			) : (
				<ul class="people">
					{data.organisers.map(o => (
						<li>
							<span class="email-address">
								{o.name} <span class="muted">· {o.email}</span>
							</span>
							<RemoveOrganiserControl organiser={o} />
						</li>
					))}
				</ul>
			)}

			<h2>Waiting for a reply ({data.invites.length})</h2>
			{data.invites.length === 0 ? (
				<p class="muted">No invites waiting.</p>
			) : (
				<ul class="people">
					{data.invites.map(i => (
						<li>
							<span class="email-address">
								{i.email}{' '}
								<span class="muted">
									· {i.expired ? 'expired' : `until ${formatExpiry(i.expiresAt)}`}
								</span>
							</span>
							<span class="actions">
								<form
									method="post"
									action={`/platform/organisers/invites/${i.id}/resend`}
									class="inline"
								>
									<button type="submit">Resend</button>
								</form>
								<form
									method="post"
									action={`/platform/organisers/invites/${i.id}/revoke`}
									class="inline"
								>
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

const REMOVE_EXPLAINED =
	"They won't be able to create new parties. They stay a host of the parties they already run, and those carry on."

/** Confirmed in a popover, or on its own page without the Popover API (see .agents/docs/conventions.md). */
function RemoveOrganiserControl({ organiser }: { organiser: { id: string; name: string } }) {
	const url = `/platform/organisers/${organiser.id}/remove`
	const dialog = `remove-${organiser.id}`
	return (
		<span class="actions">
			<a class="button small without-popover" href={url}>
				Remove
			</a>
			<button type="button" class="small with-popover" popovertarget={dialog}>
				Remove
			</button>
			<dialog id={dialog} popover="auto" aria-labelledby={`${dialog}-title`}>
				<h2 id={`${dialog}-title`}>Stop {organiser.name} being an organiser?</h2>
				<p>{REMOVE_EXPLAINED}</p>
				<form method="post" action={url}>
					<button class="primary" type="submit">
						Remove organiser
					</button>
				</form>
				<button type="button" popovertarget={dialog} popovertargetaction="hide">
					Keep them
				</button>
			</dialog>
		</span>
	)
}

/** The confirmation page for browsers without the Popover API. */
export function RemoveOrganiserPage({ organiser }: { organiser: { id: string; name: string; email: string } }) {
	return (
		<Layout title="Remove organiser">
			<p>
				<a href="/platform/organisers">← Organisers</a>
			</p>
			<h1>Stop {organiser.name} being an organiser?</h1>
			<p class="muted email-address">{organiser.email}</p>
			<p>{REMOVE_EXPLAINED}</p>
			<form method="post" action={`/platform/organisers/${organiser.id}/remove`}>
				<button class="primary" type="submit">
					Remove organiser
				</button>
			</form>
		</Layout>
	)
}

// ─── Invitees: /o/:token ────────────────────────────────────────────────────

export function OrganiserInviteLandingPage(props: { token: string; invite: OrganiserInvitePreview }) {
	const { invite } = props
	const here = `/o/${props.token}`
	const viewer = invite.viewer
	return (
		<Layout title="Become an organiser">
			<h1>Become an organiser 🎄</h1>
			<p>
				{invite.inviterName} has invited you to be an organiser on Secret Santa: you'll be able to create
				parties and invite people to them.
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
					<p class="muted">
						To be an organiser as {viewer.email} instead, ask {invite.inviterName} to invite that address.
					</p>
				</>
			) : viewer.canCreateParties ? (
				<p>
					You can already create parties. <a href="/">Go to my parties</a>
				</p>
			) : (
				<form method="post" action={here}>
					<button class="primary" type="submit">
						Become an organiser
					</button>
				</form>
			)}
		</Layout>
	)
}
