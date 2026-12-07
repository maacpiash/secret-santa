// Who may create a new account: only someone who arrived through an open party's share link,
// or a live invite sent to that exact email. (The platform owner is handled in create-auth.)
import { and, eq, gt, isNull } from 'drizzle-orm'
import type { JoinContext } from './../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { invites, parties } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

export async function isEligibleToSignUp(
  db: Db,
  email: string,
  join: JoinContext | null,
  now = new Date(),
): Promise<boolean> {
  if (!join) return false
  const tokenHash = await sha256Hex(join.token)

  if (join.kind === 'link') {
    const party = await db
      .select({ id: parties.id })
      .from(parties)
      .where(and(eq(parties.joinTokenHash, tokenHash), eq(parties.status, 'open')))
      .get()
    return party !== undefined
  }

  const invite = await db
    .select({ email: invites.email, kind: invites.kind, partyStatus: parties.status })
    .from(invites)
    .leftJoin(parties, eq(parties.id, invites.partyId))
    .where(
      and(eq(invites.tokenHash, tokenHash), isNull(invites.acceptedAt), isNull(invites.revokedAt), gt(invites.expiresAt, now)),
    )
    .get()

  if (!invite || invite.email !== email) return false // invites only work for the address they were sent to
  return invite.kind === 'organiser' || invite.partyStatus === 'open'
}
