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
// What the share-link landing page shows. Works for logged-out visitors too (viewer = null).
import { and, eq } from 'drizzle-orm'
import type { Actor, MemberStatus, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

export type ShareLinkPreview = { partyId: PartyId; name: string; membership: MemberStatus | null }

export async function previewShareLink(
	{ db }: { db: Db },
	viewer: Actor | null,
	token: string
): Promise<Result<ShareLinkPreview, 'invalid_link' | 'party_not_open'>> {
	const party = await db
		.select({ id: parties.id, name: parties.name, status: parties.status })
		.from(parties)
		.where(eq(parties.joinTokenHash, await sha256Hex(token)))
		.get()
	if (!party) return { ok: false, error: 'invalid_link' }

	const member = viewer
		? await db
				.select({ status: partyMembers.status })
				.from(partyMembers)
				.where(and(eq(partyMembers.partyId, party.id), eq(partyMembers.userId, viewer.id)))
				.get()
		: undefined

	// Existing members are sent to the party page whatever its status, so check membership first.
	const membership = member?.status ?? null
	if (party.status !== 'open' && (membership === null || membership === 'removed'))
		return { ok: false, error: 'party_not_open' }
	return { ok: true, value: { partyId: party.id, name: party.name, membership } }
}
