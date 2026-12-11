// The organiser invite email, shared by inviting and resending. The raw token only ever goes into
// this link. It comes from the app's own sender: it's about the platform, not a party.
import { formatExpiry } from '../../domain/invite-expiry'
import { emails, type Email } from '../../infrastructure/email'

export function organiserInviteEmail(to: string, p: { baseUrl: string; token: string; inviterName: string; expiresAt: Date }): Email {
  return emails.organiserInvite(to, {
    inviterName: p.inviterName,
    url: new URL(`/o/${p.token}`, p.baseUrl).toString(),
    expires: formatExpiry(p.expiresAt),
  })
}
