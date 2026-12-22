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
// Owners revoke an invite that hasn't been used. Allowed in any party status.
import { revokeOpenInvite } from '../../application/invites'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, InviteId, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'

export async function revokeInvite(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	{ partyId, inviteId }: { partyId: PartyId; inviteId: InviteId }
): Promise<Result<null, PartyAccessError | 'invite_not_found'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	return (await revokeOpenInvite(db, { kind: 'party', partyId }, inviteId, now()))
		? { ok: true, value: null }
		: { ok: false, error: 'invite_not_found' }
}
