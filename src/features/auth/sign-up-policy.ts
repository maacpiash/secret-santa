// Plugged into Better Auth's sign-up hook by the composition root. It reads the join cookie from
// the request creating the account, so the rule also covers Google sign-in, which never goes
// through our own routes.
import type { SignUpPolicy } from '../../infrastructure/auth/create-auth'
import type { Db } from '../../infrastructure/data/client'
import { readJoinContext } from '../../presentation/cookies'
import { isEligibleToSignUp } from './sign-up-eligibility'

export const signUpPolicy =
  (env: CloudflareBindings, db: Db): SignUpPolicy =>
  async ({ email, headers }) => {
    const join = await readJoinContext(headers, env.BETTER_AUTH_URL, env.COOKIE_SECRET)
    return isEligibleToSignUp(db, email, join)
  }
