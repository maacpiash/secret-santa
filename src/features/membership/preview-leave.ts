// What the "Leave this party?" confirmation page needs to know.
import { and, eq, ne } from 'drizzle-orm'
import type { Actor, MemberRole, MemberStatus, PartyId, PartyStatus, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type LeavePreview = { name: string; partyStatus: PartyStatus; role: MemberRole; status: MemberStatus }

export async function previewLeave(
	{ db }: { db: Db },
	actor: Actor,
	partyId: PartyId
): Promise<Result<LeavePreview, 'party_not_found'>> {
	const row = await db
		.select({
			name: parties.name,
			partyStatus: parties.status,
			role: partyMembers.role,
			status: partyMembers.status,
		})
		.from(partyMembers)
		.innerJoin(parties, eq(parties.id, partyMembers.partyId))
		.where(
			and(
				eq(partyMembers.partyId, partyId),
				eq(partyMembers.userId, actor.id),
				ne(partyMembers.status, 'removed')
			)
		)
		.get()
	return row ? { ok: true, value: row } : { ok: false, error: 'party_not_found' }
}
