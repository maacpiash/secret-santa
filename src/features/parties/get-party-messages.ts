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
// Hosts see which of their party's messages are their own words and which are the default, and
// which they can still change.
import { eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import { isEditable } from '../../domain/party-messages'
import {
	PARTY_MESSAGE_KINDS,
	type Actor,
	type PartyId,
	type PartyMessageKind,
	type PartyStatus,
	type Result,
} from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMessages } from '../../infrastructure/data/schema'

export type PartyMessageSummary = {
	kind: PartyMessageKind
	/** False: the default. */
	custom: boolean
	editable: boolean
	updatedAt: Date | null
	/** Null for the default, or once whoever saved it has deleted their account. */
	updatedByName: string | null
}

export type PartyMessagesPage = {
	party: { id: PartyId; name: string; status: PartyStatus }
	messages: PartyMessageSummary[]
}

export async function getPartyMessages(
	{ db }: { db: Db },
	actor: Actor,
	partyId: PartyId
): Promise<Result<PartyMessagesPage, PartyAccessError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const [party, saved] = await Promise.all([
		db
			.select({ id: parties.id, name: parties.name, status: parties.status })
			.from(parties)
			.where(eq(parties.id, partyId))
			.get(),
		db
			.select({ kind: partyMessages.kind, updatedAt: partyMessages.updatedAt, updatedByName: user.name })
			.from(partyMessages)
			.leftJoin(user, eq(user.id, partyMessages.updatedBy))
			.where(eq(partyMessages.partyId, partyId))
			.all(),
	])
	if (!party) return { ok: false, error: 'party_not_found' }

	const messages = PARTY_MESSAGE_KINDS.map((kind): PartyMessageSummary => {
		const row = saved.find((m) => m.kind === kind)
		return {
			kind,
			custom: row !== undefined,
			editable: isEditable(kind, party.status),
			updatedAt: row?.updatedAt ?? null,
			updatedByName: row?.updatedByName ?? null,
		}
	})
	return { ok: true, value: { party, messages } }
}
