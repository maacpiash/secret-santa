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
// What the invite landing page shows. Works for logged-out visitors too (viewer = null).
import { and, eq } from 'drizzle-orm'
import type { Actor, MemberStatus, PartyId, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { partyMembers } from '../../infrastructure/data/schema'
import { findInviteByToken } from './find-invite'
import { isExpired } from '../../domain/invite-expiry'

export type InvitePreview = {
	partyId: PartyId
	partyName: string
	inviterName: string
	/** The invited address. Shown only to whoever holds the link, so they can tell if it's theirs. */
	email: string
	coHost: boolean
	viewer: { email: string; emailMatches: boolean; membership: MemberStatus | null } | null
}

export type PreviewInviteError = 'invalid_invite' | 'expired' | 'party_not_open'

export async function previewInvite(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	viewer: Actor | null,
	token: string
): Promise<Result<InvitePreview, PreviewInviteError>> {
	const invite = await findInviteByToken(db, token)
	if (!invite || invite.revokedAt) return { ok: false, error: 'invalid_invite' }

	const viewerRow = viewer
		? await db
				.select({ email: user.email, membership: partyMembers.status })
				.from(user)
				.leftJoin(partyMembers, and(eq(partyMembers.userId, user.id), eq(partyMembers.partyId, invite.partyId)))
				.where(eq(user.id, viewer.id))
				.get()
		: undefined

	const preview: InvitePreview = {
		partyId: invite.partyId,
		partyName: invite.partyName,
		inviterName: invite.inviterName,
		email: invite.email,
		coHost: invite.role === 'owner',
		viewer: viewerRow
			? {
					email: viewerRow.email,
					emailMatches: viewerRow.email === invite.email,
					membership: viewerRow.membership,
				}
			: null,
	}

	// Already in (e.g. opening the link again after accepting): the route sends them to the party.
	if (preview.viewer?.membership === 'approved') return { ok: true, value: preview }

	if (invite.acceptedAt) return { ok: false, error: 'invalid_invite' } // used, by someone else or before they left
	if (isExpired(invite.expiresAt, now())) return { ok: false, error: 'expired' }
	if (invite.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }
	return { ok: true, value: preview }
}
