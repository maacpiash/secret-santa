// The invite email, shared by sending and resending. The raw token only ever goes into this link.
import type { MemberRole } from '../../domain/types'
import { emails, type Email } from '../../infrastructure/email'
import { formatExpiry } from './invite-expiry'

export function inviteEmail(
  to: string,
  p: { baseUrl: string; token: string; inviterName: string; partyName: string; role: MemberRole; expiresAt: Date },
): Email {
  return emails.partyInvite(to, {
    inviterName: p.inviterName,
    partyName: p.partyName,
    url: new URL(`/i/${p.token}`, p.baseUrl).toString(),
    expires: formatExpiry(p.expiresAt),
    coHost: p.role === 'owner',
  })
}
