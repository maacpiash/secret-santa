// Owners promote an approved guest to co-host, or demote an owner to guest. Allowed in any party
// status: it changes who manages the party, not who's in the draw. The database's `last_owner`
// trigger stops the last owner being demoted, even if two owners demote each other at once.
import { and, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { partyMembers } from '../../infrastructure/data/schema'
import type { MemberActionInput } from './approve-member'
import { findMember } from './find-member'

export async function setCoHost(
	{ db }: { db: Db },
	actor: Actor,
	{ partyId, userId, coHost }: MemberActionInput & { coHost: boolean }
): Promise<Result<null, PartyAccessError | 'member_not_found' | 'not_approved' | 'last_owner'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const member = await findMember(db, partyId, userId)
	if (!member || member.status === 'removed') return { ok: false, error: 'member_not_found' }
	if (member.status !== 'approved') return { ok: false, error: 'not_approved' } // owners must be approved (CHECK)
	if (member.role === (coHost ? 'owner' : 'guest')) return { ok: true, value: null } // already so

	try {
		await db
			.update(partyMembers)
			.set({ role: coHost ? 'owner' : 'guest' })
			.where(
				and(
					eq(partyMembers.partyId, partyId),
					eq(partyMembers.userId, userId),
					eq(partyMembers.status, 'approved')
				)
			)
	} catch (err) {
		if (hasDbErrorCode(err, 'last_owner')) return { ok: false, error: 'last_owner' }
		throw err
	}
	return { ok: true, value: null }
}
