// How long an invite link works (party and organiser invites), and how its expiry reads in emails and pages.

export const INVITE_TTL_DAYS = 14

export const inviteExpiresAt = (now: Date) => new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000)

export const isExpired = (expiresAt: Date, now: Date) => expiresAt.getTime() <= now.getTime()

/** e.g. "Tue 22 December 2026". Sydney time: the parties are Australian (AUD budgets). */
export const formatExpiry = (expiresAt: Date) =>
  new Intl.DateTimeFormat('en-AU', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Australia/Sydney',
  }).format(expiresAt)
