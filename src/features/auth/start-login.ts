// One email box for everyone: existing accounts get a magic link; new accounts get a code,
// but only if they're allowed to sign up. Ineligible addresses see the same "enter your code"
// screen and simply never receive one, so the form can't be used to probe who's allowed in.
import { eq } from 'drizzle-orm'
import type { JoinContext } from '../../domain/types'
import { normalizeEmail, type Auth } from '../../infrastructure/auth/create-auth'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { isEligibleToSignUp } from './sign-up-eligibility'

export type StartLoginDeps = { db: Db; auth: Auth; platformOwnerEmail: string; headers: Headers }
export type StartLoginResult = { method: 'magic-link' | 'code'; email: string }

export async function startLogin(
  { db, auth, platformOwnerEmail, headers }: StartLoginDeps,
  /** `next` must already be a safe same-site path (safeNext); magic links return there. */
  input: { email: string; join: JoinContext | null; next: string },
): Promise<StartLoginResult> {
  const email = normalizeEmail(input.email)

  const existing = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).get()
  if (existing) {
    await auth.api.signInMagicLink({ body: { email, callbackURL: input.next }, headers })
    return { method: 'magic-link', email }
  }

  const eligible = email === normalizeEmail(platformOwnerEmail) || (await isEligibleToSignUp(db, email, input.join))
  if (eligible) await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } })
  return { method: 'code', email }
}
