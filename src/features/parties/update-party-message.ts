// Hosts save a party message in their own words, while it can still be sent (domain/party-messages.ts:
// invites while open, the draw email until the draw, the reveal page's note any time).
import { inArray, sql } from 'drizzle-orm'
import type { MessageDraft } from '../../application/party-message'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import { editableStatuses, isEditable } from '../../domain/party-messages'
import type { Actor, PartyId, Result } from '../../domain/types'
import { toStoredHtml } from '../../infrastructure/content/sanitise'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMessages } from '../../infrastructure/data/schema'

export type PartyMessageError = PartyAccessError | 'not_editable'

export async function updatePartyMessage(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  actor: Actor,
  /** `draft` comes from parseMessageForm: cleaned and checked. */
  { partyId, draft }: { partyId: PartyId; draft: MessageDraft },
): Promise<Result<null, PartyMessageError>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access
  if (!isEditable(draft.kind, access.value.partyStatus)) return { ok: false, error: 'not_editable' }

  // Guarded: written only while the party's status still allows it, so a lock or a draw that lands
  // between the check above and here wins, and the message that went out is the one that's kept.
  const t = partyMessages
  const p = parties
  const saved = await db
    .insert(t)
    .select(
      sql`select ${partyId}, ${draft.kind}, ${draft.subject}, ${draft.buttonLabel}, ${toStoredHtml(draft.body)}, ${now().getTime()}, ${actor.id}
          from ${p} where ${p.id} = ${partyId} and ${inArray(p.status, [...editableStatuses(draft.kind)])}`,
    )
    .onConflictDoUpdate({
      target: [t.partyId, t.kind],
      set: {
        subject: sql`excluded.subject`,
        buttonLabel: sql`excluded.button_label`,
        bodyHtml: sql`excluded.body_html`,
        updatedAt: sql`excluded.updated_at`,
        updatedBy: sql`excluded.updated_by`,
      },
    })
    .returning({ kind: t.kind })
  return saved.length === 1 ? { ok: true, value: null } : { ok: false, error: 'not_editable' }
}
