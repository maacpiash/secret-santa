// The Google account linked to a user, if any, for the account page.
import { and, eq } from 'drizzle-orm'
import type { UserId } from '../../domain/types'
import { account } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'

export type LinkedGoogleAccount = {
  /** Better Auth's row id: what `unlinkAccount` takes. */
  rowId: string
  /** The Google address, for display; null if Google didn't give one. */
  email: string | null
}

export async function findGoogleAccount(db: Db, userId: UserId): Promise<LinkedGoogleAccount | null> {
  const row = await db
    .select({ id: account.id, idToken: account.idToken })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'google')))
    .get()
  return row ? { rowId: row.id, email: emailFromIdToken(row.idToken) } : null
}

/**
 * Reads `email` from the ID token Better Auth stored at sign-in or link time. Not verified here:
 * Better Auth verified it when Google sent it, and it's only shown to the account's own user.
 */
export function emailFromIdToken(idToken: string | null): string | null {
  const payload = idToken?.split('.')[1]
  if (!payload) return null
  try {
    const bytes = Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0))
    const email: unknown = JSON.parse(new TextDecoder().decode(bytes)).email
    return typeof email === 'string' ? email : null
  } catch {
    return null
  }
}
