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

/** Share-link landing. Logged out: log in or sign up first (the join cookie is already set). */
export function JoinPage(props: { partyName: string; token: string; userName: string | null }) {
	const here = `/p/${props.token}`
	return (
		<Layout title={`Join ${props.partyName}`}>
			<h1>{props.partyName} 🎁</h1>
			<p>You've been invited to join this Secret Santa.</p>
			{props.userName ? (
				<>
					<form method="post" action={here}>
						<button class="primary" type="submit">
							Ask to join
						</button>
					</form>
					<p class="muted">Logged in as {props.userName}. A host will approve you before the draw.</p>
				</>
			) : (
				<>
					<p>
						<a class="button primary" href={`/login?next=${encodeURIComponent(here)}`}>
							Log in or sign up to join
						</a>
					</p>
					<p class="muted">New here? Use this browser to sign up, and you'll come back to this page.</p>
				</>
			)}
		</Layout>
	)
}

/** After the draw, what leaving or removing someone does to it (application/drop-out.ts). */
export const AFTER_DRAW_NOTE =
	'Names have been drawn: whoever was buying for them will buy for their recipient instead, and gets an email. If that would leave only 2 people in the draw, the draw is cancelled and the party reopens.'

export function LeavePage(props: {
	partyId: string
	name: string
	isOwner: boolean
	isPending: boolean
	isDrawn: boolean
}) {
	const back = `/parties/${props.partyId}`
	if (props.isPending) {
		return (
			<Layout title={`Withdraw from ${props.name}`}>
				<h1>Withdraw your request to join {props.name}?</h1>
				<p class="muted">To ask again later, you'll need a host to add you.</p>
				<form method="post" action={`${back}/leave`}>
					<button class="primary" type="submit">
						Withdraw my request
					</button>
				</form>
				<p>
					<a href={back}>Keep my request</a>
				</p>
			</Layout>
		)
	}
	return (
		<Layout title={`Leave ${props.name}`}>
			<h1>Leave {props.name}?</h1>
			{props.isDrawn ? (
				<p>
					Names have been drawn: whoever was buying for you will buy for your recipient instead. If that would
					leave only 2 people in the draw, the draw is cancelled.
					{props.isOwner && " You'll stop being a host, too."}
				</p>
			) : (
				<p>You won't be in the draw.{props.isOwner && " You'll stop being a host, too."}</p>
			)}
			<p class="muted">To come back later, you'll need a host to add you again.</p>
			<form method="post" action={`${back}/leave`}>
				<button class="primary" type="submit">
					Leave the party
				</button>
			</form>
			<p>
				<a href={back}>Stay in the party</a>
			</p>
		</Layout>
	)
}

/** Removing someone after the draw changes it, so it's confirmed on a page first. */
export function RemoveMemberPage(props: { partyId: string; userId: string; partyName: string; memberName: string }) {
	const back = `/parties/${props.partyId}`
	return (
		<Layout title={`Remove ${props.memberName}`}>
			<h1>
				Remove {props.memberName} from {props.partyName}?
			</h1>
			<p>{AFTER_DRAW_NOTE}</p>
			<form method="post" action={`${back}/members/${props.userId}/remove`}>
				<button class="primary" type="submit">
					Remove {props.memberName}
				</button>
			</form>
			<p>
				<a href={back}>Keep them in the party</a>
			</p>
		</Layout>
	)
}
