// Someone opened an invite, then typed a different address that has no account here. That address
// can't sign up, and the login form normally doesn't say so (it looks the same whether or not a
// code goes out, so it can't be used to find out who's allowed in). Here that caution protects
// nothing: the invite page already showed this browser the invited address. So we say which
// address the invite is for, instead of leaving them waiting for a code that never comes.
import { eq } from 'drizzle-orm'
import type { JoinContext } from '../../domain/types'
import { normalizeEmail } from '../../infrastructure/auth/create-auth'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invitedAddress } from './sign-up-eligibility'

/**
 * The address the join cookie's invite is for, when `email` is a different one with no account.
 * Null when there's nothing to say: no live invite, the right address, an existing account (it
 * logs in as usual, and the invite page then says it's the wrong one), or the platform owner.
 */
export async function findInviteMismatch(
  { db, platformOwnerEmail, now = new Date() }: { db: Db; platformOwnerEmail: string; now?: Date },
  input: { email: string; join: JoinContext | null },
): Promise<string | null> {
  const email = normalizeEmail(input.email)
  if (email === normalizeEmail(platformOwnerEmail)) return null

  const invited = await invitedAddress(db, input.join, now)
  if (!invited || invited === email) return null

  const account = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).get()
  return account ? null : invited
}
