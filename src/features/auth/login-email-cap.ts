// A daily cap on login emails (codes and magic links) per address. The rate-limit binding counts
// a minute at most; this counts a day, in D1. It bounds how many codes anyone can guess at for an
// address that hasn't signed up yet (3 tries per code, so 15 guesses a day against 1,000,000
// codes), and how many emails a stranger can send to a friend's inbox.
import { lt, sql } from 'drizzle-orm'
import { normalizeEmail } from '../../infrastructure/auth/create-auth'
import type { Db } from '../../infrastructure/data/client'
import { loginEmailRequests } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

/** Friends sign up once and stay logged in for 30 days, so 5 a day is plenty. */
export const DAILY_LOGIN_EMAILS = 5
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Records a login-email request for `email` and returns true, or returns false (recording nothing)
 * when the address has had DAILY_LOGIN_EMAILS in the last 24 hours. Call it for every request that
 * passed the bot check, whether or not an email will go out, so a refusal can't reveal whether the
 * address has an account or an invite.
 *
 * One batch: rows older than a day go, then a guarded insert that only adds a row while the count
 * is under the cap, so two requests at once can't both take the last place.
 */
export async function claimLoginEmail({ db, now = () => new Date() }: { db: Db; now?: () => Date }, email: string): Promise<boolean> {
  const addressHash = await sha256Hex(normalizeEmail(email))
  const at = now().getTime()
  const dayAgo = at - DAY_MS
  const t = loginEmailRequests
  const [, inserted] = await db.batch([
    db.delete(t).where(lt(t.requestedAt, new Date(dayAgo))),
    db
      .insert(t)
      .select(
        sql`select ${addressHash}, ${at} where (
          select count(*) from ${t} where ${t.addressHash} = ${addressHash} and ${t.requestedAt} > ${dayAgo}
        ) < ${DAILY_LOGIN_EMAILS}`,
      )
      .returning({ addressHash: t.addressHash }),
  ])
  return inserted.length === 1
}
