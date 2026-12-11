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
  { partyId, kind }: { partyId: PartyId; kind: PartyMessageKind },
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
    .where(and(eq(partyMessages.partyId, partyId), eq(partyMessages.kind, kind), inArray(partyMessages.partyId, editable)))
    .returning({ kind: partyMessages.kind })
  if (deleted.length === 1) return { ok: true, value: null }

  // Nothing deleted: already the default (fine), or the party moved on since the check.
  const party = await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get()
  return party && isEditable(kind, party.status) ? { ok: true, value: null } : { ok: false, error: 'not_editable' }
}
