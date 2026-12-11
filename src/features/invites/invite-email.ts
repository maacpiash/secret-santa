// The invite email, shared by sending and resending. The raw token only ever goes into this link.
// It comes from the party's own address (`<emailName>@<sending domain>`, named after the party) when it has one.
import type { MemberRole } from '../../domain/types'
import { emails, type Email } from '../../infrastructure/email'
import { formatExpiry } from '../../domain/invite-expiry'

export function inviteEmail(
  to: string,
  p: {
    baseUrl: string
    token: string
    inviterName: string
    partyName: string
    emailName: string | null
    role: MemberRole
    expiresAt: Date
  },
): Email {
  return emails.partyInvite(to, {
    inviterName: p.inviterName,
    partyName: p.partyName,
    url: new URL(`/i/${p.token}`, p.baseUrl).toString(),
    expires: formatExpiry(p.expiresAt),
    coHost: p.role === 'owner',
    from: p.emailName ? { localPart: p.emailName, name: p.partyName } : undefined,
  })
}
