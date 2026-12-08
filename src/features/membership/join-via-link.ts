// Someone with the share link asks to join: they become a pending guest until an owner approves.
import { and, eq, sql } from 'drizzle-orm'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

export type JoinViaLinkError = 'invalid_link' | 'party_not_open' | 'removed'

export async function joinViaLink(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  actor: Actor,
  token: string,
): Promise<Result<{ partyId: PartyId; joined: boolean }, JoinViaLinkError>> {
  const tokenHash = await sha256Hex(token)

  // One guarded statement (see data-model.md): inserts only if the link is current and the party
  // is open at that instant, so a lock landing at the same time can't let anyone slip in.
  // ON CONFLICT: existing members (any status) are left exactly as they are.
  const inserted = await db.all<{ party_id: PartyId }>(sql`
    INSERT INTO party_members (party_id, user_id, role, status, participates, source, joined_at)
    SELECT id, ${actor.id}, 'guest', 'pending', 1, 'link', ${now().getTime()}
      FROM parties
     WHERE join_token_hash = ${tokenHash} AND status = 'open'
    ON CONFLICT (party_id, user_id) DO NOTHING
    RETURNING party_id`)
  if (inserted.length > 0) return { ok: true, value: { partyId: inserted[0].party_id, joined: true } }

  // Nothing inserted: work out why.
  const party = await db
    .select({ id: parties.id })
    .from(parties)
    .where(eq(parties.joinTokenHash, tokenHash))
    .get()
  if (!party) return { ok: false, error: 'invalid_link' }

  const member = await db
    .select({ status: partyMembers.status })
    .from(partyMembers)
    .where(and(eq(partyMembers.partyId, party.id), eq(partyMembers.userId, actor.id)))
    .get()
  if (member?.status === 'removed') return { ok: false, error: 'removed' } // an owner took them out; don't let the link undo it
  if (member) return { ok: true, value: { partyId: party.id, joined: false } }
  return { ok: false, error: 'party_not_open' }
}
