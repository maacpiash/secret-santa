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
import { raw } from 'hono/html'
import { MIN_DRAW_PARTICIPANTS } from '../../domain/types'
import { Layout } from '../../presentation/views/layout'
import type { MyRecipient } from './get-my-recipient'
import type { ExclusionsPage as ExclusionsData } from './list-exclusions'
import type { DrawPreview } from './preview-draw'

const formatBudget = (cents: number, currency: string) =>
	new Intl.NumberFormat('en-AU', {
		style: 'currency',
		currency,
		minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
	}).format(cents / 100)

// UTC on both sides, so a calendar date never shifts a day with the server's time zone.
const formatDate = (isoDate: string) =>
	new Intl.DateTimeFormat('en-AU', {
		weekday: 'short',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC',
	}).format(new Date(`${isoDate}T00:00:00Z`))

/** For browsers without the Popover API: the party page links here instead of opening its dialog. */
export function DrawConfirmPage({ preview }: { preview: DrawPreview }) {
	const back = `/parties/${preview.partyId}`
	const enough = preview.participants >= MIN_DRAW_PARTICIPANTS
	return (
		<Layout title={`Draw names for ${preview.name}`}>
			<h1>Draw names for {preview.name}?</h1>
			{enough ? (
				<>
					<p>
						{preview.participants} people are in the draw. Each of them gets an email saying names are
						drawn, and can then log in to see who they're buying for.
					</p>
					<p>
						<strong>This can't be undone.</strong> Nobody, not even the hosts, can see who drew whom.
					</p>
					<form method="post" action={`${back}/draw`}>
						<button class="primary" type="submit">
							Draw names
						</button>
					</form>
				</>
			) : (
				<p>
					At least {MIN_DRAW_PARTICIPANTS} people need to be in the draw; there are {preview.participants}.
					Unlock the party to add people.
				</p>
			)}
			<p>
				<a href={back}>Back to the party</a>
			</p>
		</Layout>
	)
}

export function RecipientPage({ data }: { data: MyRecipient }) {
	const { party, outcome } = data
	return (
		<Layout title={`${party.name}: your recipient`}>
			<p>
				<a href={`/parties/${party.id}`}>← Back to the party</a>
			</p>
			<h1>{party.name}</h1>
			{outcome.kind === 'buying_for' ? (
				data.message ? (
					<>{raw(data.message)}</>
				) : (
					<>
						<p>You're buying a gift for</p>
						<p class="recipient">{outcome.name}</p>
						<dl>
							<dt>Budget</dt>
							<dd>
								{party.budgetCents === null
									? 'Not set'
									: formatBudget(party.budgetCents, party.currency)}
							</dd>
							<dt>Swap date</dt>
							<dd>{party.swapDate ? formatDate(party.swapDate) : 'Not set'}</dd>
						</dl>
					</>
				)
			) : outcome.kind === 'not_in_draw' ? (
				<p>You're not in the draw for this party, so you're not buying for anyone.</p>
			) : (
				<p>The person you drew has left the party. Ask a host to sort it out.</p>
			)}
		</Layout>
	)
}

/** Hosts only. Changes only while the party is open; afterwards it's read-only. */
export function ExclusionsPage({ data, error }: { data: ExclusionsData; error?: string }) {
	const { party, people, pairs } = data
	const base = `/parties/${party.id}/exclusions`
	const open = party.status === 'open'
	return (
		<Layout title={`${party.name}: who can't draw whom`}>
			<p>
				<a href={`/parties/${party.id}`}>← Back to the party</a>
			</p>
			<h1>Who can't draw whom</h1>
			<p class="muted">
				For people who shouldn't buy for each other, like a couple. It works both ways. Only hosts see this
				list: it would give guests a clue about who drew them.
			</p>
			{pairs.length === 0 ? (
				<p class="muted">Nobody yet: anyone can draw anyone.</p>
			) : (
				<ul class="people">
					{pairs.map(({ a, b }) => (
						<li>
							<span>
								{a.name} and {b.name}
							</span>
							{open && (
								<form method="post" action={`${base}/remove`} class="inline">
									<input type="hidden" name="a" value={a.userId} />
									<input type="hidden" name="b" value={b.userId} />
									<button type="submit">Remove</button>
								</form>
							)}
						</li>
					))}
				</ul>
			)}
			{open ? (
				people.length >= 2 && (
					<form method="post" action={base}>
						<h2>Add a pair</h2>
						{error && <p class="error">{error}</p>}
						<label>
							This person
							<select name="a" required>
								{people.map((p) => (
									<option value={p.userId}>{p.name}</option>
								))}
							</select>
						</label>
						<label>
							can't draw, or be drawn by
							<select name="b" required>
								{people.map((p, i) => (
									<option value={p.userId} selected={i === 1}>
										{p.name}
									</option>
								))}
							</select>
						</label>
						<button class="primary" type="submit">
							Add
						</button>
					</form>
				)
			) : (
				<p class="muted">The party is locked, so this list can't change. Unlock it to make changes.</p>
			)}
		</Layout>
	)
}
