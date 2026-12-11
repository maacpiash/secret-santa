// The owners' invites page: invites not yet accepted or cancelled, expired ones included
// (they can be resent). Owners typed these addresses, so showing them to owners is fine.
import { and, desc, eq, isNull } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { invites, parties } from '../../infrastructure/data/schema'
import { isExpired } from '../../domain/invite-expiry'

export type InvitesPageData = Awaited<ReturnType<typeof load>>

export async function listInvites(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  actor: Actor,
  partyId: PartyId,
): Promise<Result<InvitesPageData, PartyAccessError>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access
  return { ok: true, value: await load(db, partyId, now()) }
}

async function load(db: Db, partyId: PartyId, at: Date) {
  const [party, rows] = await Promise.all([
    db.select({ name: parties.name, status: parties.status }).from(parties).where(eq(parties.id, partyId)).get(),
    db
      .select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt })
      .from(invites)
      .where(and(eq(invites.partyId, partyId), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
      .orderBy(desc(invites.createdAt))
      .all(),
  ])
  return {
    partyId,
    partyName: party!.name,
    partyStatus: party!.status,
    invites: rows.map((i) => ({ ...i, role: i.role ?? 'guest', expired: isExpired(i.expiresAt, at) })),
  }
}
