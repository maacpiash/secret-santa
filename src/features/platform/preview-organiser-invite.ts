// What the organiser invite landing page shows. Works for logged-out visitors too (viewer = null).
import { eq } from 'drizzle-orm'
import { isExpired } from '../../domain/invite-expiry'
import { canCreateParties, isPlatformRole, type Actor, type Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { findOrganiserInviteByToken } from './find-organiser-invite'

export type OrganiserInvitePreview = {
  inviterName: string
  /** The invited address. Shown only to whoever holds the link, so they can tell if it's theirs. */
  email: string
  viewer: { email: string; emailMatches: boolean; canCreateParties: boolean } | null
  /** This viewer accepted it already (opening the link again): the route sends them home. */
  acceptedByViewer: boolean
}

export type PreviewOrganiserInviteError = 'invalid_invite' | 'expired'

export async function previewOrganiserInvite(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  viewer: Actor | null,
  token: string,
): Promise<Result<OrganiserInvitePreview, PreviewOrganiserInviteError>> {
  const invite = await findOrganiserInviteByToken(db, token)
  if (!invite || invite.revokedAt) return { ok: false, error: 'invalid_invite' }

  const me = viewer ? await db.select({ email: user.email, role: user.role }).from(user).where(eq(user.id, viewer.id)).get() : undefined
  const preview: OrganiserInvitePreview = {
    inviterName: invite.inviterName,
    email: invite.email,
    viewer: me
      ? { email: me.email, emailMatches: me.email === invite.email, canCreateParties: isPlatformRole(me.role) && canCreateParties(me.role) }
      : null,
    acceptedByViewer: viewer !== null && invite.acceptedBy === viewer.id,
  }

  if (invite.acceptedAt) return preview.acceptedByViewer ? { ok: true, value: preview } : { ok: false, error: 'invalid_invite' }
  if (isExpired(invite.expiresAt, now())) return { ok: false, error: 'expired' }
  return { ok: true, value: preview }
}
