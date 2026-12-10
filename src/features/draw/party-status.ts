// After a guarded statement changes nothing, the party's status says why. Only for picking a
// message: the decision itself was made by the guarded write.
import { eq } from 'drizzle-orm'
import type { PartyId, PartyStatus } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'

/** The party's status now; undefined if it's gone. */
export async function partyStatus(db: Db, partyId: PartyId): Promise<PartyStatus | undefined> {
  return (await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get())?.status
}
