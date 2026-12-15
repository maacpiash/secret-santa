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
// Security and audit events: one JSON object per line in Workers Logs (`observability` in
// wrangler.jsonc), searchable by `event`. The catalogue is in docs/logging.md.
//
// Ids only: user, party and invite ids, a hash of an email address (`addressHash`), and the
// caller's IP on refusals. Never an email address, a name, a code, a token, a link or a cookie.

export type AuditEvent =
	// Logging in and signing up
	| 'login.email_requested'
	| 'login.refused'
	| 'login.code_failed'
	| 'login.link_failed'
	| 'login.succeeded'
	| 'logout'
	| 'signup.succeeded'
	| 'signup.refused'
	| 'rate_limit.hit'
	// Your account
	| 'account.google_added'
	| 'account.google_unlinked'
	| 'account.deleted'
	// Hosts and guests
	| 'party.created'
	| 'party.updated'
	| 'party.deleted'
	| 'share_link.created'
	| 'share_link.disabled'
	| 'party_message.updated'
	| 'party_message.reset'
	| 'party_message.test_sent'
	| 'invites.sent'
	| 'invite.resent'
	| 'invite.revoked'
	| 'invite.accepted'
	| 'invite.refused'
	| 'party.joined_by_link'
	| 'member.approved'
	| 'member.removed'
	| 'member.co_host_changed'
	| 'member.participation_changed'
	| 'member.left'
	// The draw (never who drew whom)
	| 'party.locked'
	| 'party.unlocked'
	| 'party.drawn'
	| 'draw.santa_took_over'
	| 'draw.loop_repaired'
	| 'draw.cancelled'
	| 'exclusion.added'
	| 'exclusion.removed'
	// The platform owner and organisers
	| 'organiser_invite.sent'
	| 'organiser_invite.resent'
	| 'organiser_invite.revoked'
	| 'organiser_invite.accepted'
	| 'organiser_invite.refused'
	| 'organiser.removed'

export type AuditFields = Record<string, string | number | boolean | null | undefined>

export function logEvent(event: AuditEvent, fields: AuditFields = {}): void {
	console.log({ event, ...fields })
}
