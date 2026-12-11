// The platform owner takes the organiser role away: the person can't create parties any more,
// but stays a host of the parties they already run (that's their party role, not this one), and
// those parties carry on. Takes effect on their next request: the session reads the role afresh.
import { and, eq } from 'drizzle-orm'
import { isPlatformOwner, type Actor, type Result, type UserId } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'

export async function removeOrganiser(
  { db, now = () => new Date() }: { db: Db; now?: () => Date },
  actor: Actor,
  organiserId: UserId,
): Promise<Result<null, 'forbidden' | 'not_an_organiser'>> {
  if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

  // Guarded on the role, so it can never touch the platform owner or someone who isn't one.
  const updated = await db
    .update(user)
    .set({ role: 'user', updatedAt: now() })
    .where(and(eq(user.id, organiserId), eq(user.role, 'organiser')))
    .returning({ id: user.id })
  return updated.length > 0 ? { ok: true, value: null } : { ok: false, error: 'not_an_organiser' }
}
