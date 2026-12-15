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
// Hosts go back to the default wording for a party message, while it can still change.
import { and, eq, inArray } from 'drizzle-orm'
import { requirePartyRole } from '../../application/require-party-role'
import { editableStatuses, isEditable } from '../../domain/party-messages'
import type { Actor, PartyId, PartyMessageKind, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMessages } from '../../infrastructure/data/schema'
import type { PartyMessageError } from './update-party-message'

export async function resetPartyMessage(
	{ db }: { db: Db },
	actor: Actor,
	{ partyId, kind }: { partyId: PartyId; kind: PartyMessageKind }
): Promise<Result<null, PartyMessageError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (!isEditable(kind, access.value.partyStatus)) return { ok: false, error: 'not_editable' }

	// Guarded like saving: only while the party's status still allows changing it.
	const editable = db
		.select({ id: parties.id })
		.from(parties)
		.where(and(eq(parties.id, partyId), inArray(parties.status, [...editableStatuses(kind)])))
	const deleted = await db
		.delete(partyMessages)
		.where(
			and(
				eq(partyMessages.partyId, partyId),
				eq(partyMessages.kind, kind),
				inArray(partyMessages.partyId, editable)
			)
		)
		.returning({ kind: partyMessages.kind })
	if (deleted.length === 1) return { ok: true, value: null }

	// Nothing deleted: already the default (fine), or the party moved on since the check.
	const party = await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get()
	return party && isEditable(kind, party.status) ? { ok: true, value: null } : { ok: false, error: 'not_editable' }
}
