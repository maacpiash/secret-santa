// Turns the owner's "one email per line" box into clean addresses. An adapter for routes.tsx:
// it uses the HTTP layer's email check, and the use case only ever sees normalised addresses.
import { normalizeEmail } from '../../infrastructure/auth/create-auth'
import { looksLikeEmail } from '../../presentation/http'

export const MAX_INVITES_PER_SEND = 50

export type EmailList = { emails: string[]; invalid: string[]; tooMany: boolean }

/** Splits on new lines, commas, semicolons and spaces; lowercases; drops duplicates and blanks. */
export function parseEmailList(raw: string): EmailList {
  const seen = new Set<string>()
  const invalid: string[] = []
  for (const part of raw.split(/[\s,;]+/)) {
    // Pasted from a mail client: "Name <a@b.com>" → a@b.com
    const value = normalizeEmail(part.replace(/^<|>$/g, ''))
    if (!value) continue
    if (looksLikeEmail(value)) seen.add(value)
    else invalid.push(part.trim())
  }
  const emails = [...seen]
  return { emails, invalid, tooMany: emails.length > MAX_INVITES_PER_SEND }
}
