// Owners send an invite again with a fresh link and a fresh expiry. We only keep the old link's
// hash, so we can't re-send the same link; replacing the hash also kills the old one.
import { and, eq, isNull } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, InviteId, PartyId, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import { invites, parties } from '../../infrastructure/data/schema'
import { randomToken, sha256Hex } from '../../infrastructure/security/tokens'
import { inviteEmail } from './invite-email'
import { inviteExpiresAt } from './invite-expiry'
import type { InviteDeps } from './send-invites'

export async function resendInvite(
  { db, mailer, baseUrl, now = () => new Date(), newToken = randomToken }: InviteDeps,
  actor: Actor,
  { partyId, inviteId }: { partyId: PartyId; inviteId: InviteId },
): Promise<Result<null, PartyAccessError | 'party_not_open' | 'invite_not_found'>> {
  const access = await requirePartyRole(db, partyId, actor.id, 'owner')
  if (!access.ok) return access
  if (access.value.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }

  const token = newToken()
  const expiresAt = inviteExpiresAt(now())
  const [updated] = await db
    .update(invites)
    .set({ tokenHash: await sha256Hex(token), expiresAt, invitedBy: actor.id })
    .where(and(eq(invites.id, inviteId), eq(invites.partyId, partyId), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
    .returning({ email: invites.email, role: invites.role })
  if (!updated) return { ok: false, error: 'invite_not_found' }

  const names = await db
    .select({ partyName: parties.name, inviterName: user.name })
    .from(parties)
    .innerJoin(user, eq(user.id, actor.id))
    .where(eq(parties.id, partyId))
    .get()
  await mailer.send(
    inviteEmail(updated.email, {
      baseUrl,
      token,
      inviterName: names!.inviterName,
      partyName: names!.partyName,
      role: updated.role ?? 'guest',
      expiresAt,
    }),
  )
  return { ok: true, value: null }
}
