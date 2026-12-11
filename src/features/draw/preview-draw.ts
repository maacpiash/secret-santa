// What the draw confirmation page shows: the party's name and how many people are in the draw.
import { and, count, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type DrawPreview = { partyId: PartyId; name: string; participants: number }

export async function previewDraw(
	{ db }: { db: Db },
	actor: Actor,
	partyId: PartyId
): Promise<Result<DrawPreview, PartyAccessError | 'party_not_locked' | 'already_drawn'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (access.value.partyStatus === 'drawn') return { ok: false, error: 'already_drawn' }
	if (access.value.partyStatus !== 'locked') return { ok: false, error: 'party_not_locked' }

	const [party, inDraw] = await Promise.all([
		db.select({ name: parties.name }).from(parties).where(eq(parties.id, partyId)).get(),
		db
			.select({ n: count() })
			.from(partyMembers)
			.where(
				and(
					eq(partyMembers.partyId, partyId),
					eq(partyMembers.status, 'approved'),
					eq(partyMembers.participates, true)
				)
			)
			.get(),
	])
	if (!party) return { ok: false, error: 'party_not_found' }
	return { ok: true, value: { partyId, name: party.name, participants: inDraw?.n ?? 0 } }
}
