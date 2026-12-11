// Looks up an organiser invite by its link token (hashed: the raw token is never stored).
import { and, eq } from 'drizzle-orm'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

export async function findOrganiserInviteByToken(db: Db, token: string) {
  return db
    .select({
      id: invites.id,
      email: invites.email,
      expiresAt: invites.expiresAt,
      acceptedAt: invites.acceptedAt,
      acceptedBy: invites.acceptedBy,
      revokedAt: invites.revokedAt,
      inviterName: user.name,
    })
    .from(invites)
    .innerJoin(user, eq(user.id, invites.invitedBy))
    .where(and(eq(invites.tokenHash, await sha256Hex(token)), eq(invites.kind, 'organiser')))
    .get()
}
