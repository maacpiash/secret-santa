import { Hono, type Context } from 'hono'
import type { PartyAccessError } from '../../application/require-party-role'
import { MIN_DRAW_PARTICIPANTS, type PartyId } from '../../domain/types'
import type { AppEnv } from '../../presentation/app-env'
import { audit } from '../../presentation/audit'
import { currentActor, requireUser } from '../../presentation/middleware'
import { MessagePage } from '../../presentation/views/message-page'
import { getMyRecipient } from './get-my-recipient'
import { lockParty, type LockPartyError } from './lock-party'
import { previewDraw } from './preview-draw'
import { runDraw, type RunDrawError } from './run-draw'
import { unlockParty, type UnlockPartyError } from './unlock-party'
import { DrawConfirmPage, RecipientPage } from './views'

type Ctx = Context<AppEnv>

export const drawRoutes = new Hono<AppEnv>()

for (const path of ['/parties/:id/lock', '/parties/:id/unlock', '/parties/:id/draw', '/parties/:id/recipient']) {
  drawRoutes.use(path, requireUser)
}

// Branded at the boundary; an id that isn't a party fails the use case's access check.
const partyIdParam = (c: Ctx) => c.req.param('id') as PartyId

type DrawError = PartyAccessError | LockPartyError | UnlockPartyError | RunDrawError | 'not_drawn'

const MESSAGES: Record<Exclude<DrawError, 'party_not_found'>, [status: 403 | 409, title: string, message: string]> = {
  forbidden: [403, 'Hosts only', "Only the party's hosts can do that."],
  has_pending: [409, 'People are waiting', 'Approve or decline everyone waiting to join, then lock the party.'],
  party_drawn: [409, 'Already drawn', 'Names have been drawn, so the party stays locked.'],
  already_drawn: [409, 'Already drawn', 'Names have already been drawn for this party.'],
  party_not_locked: [409, 'Lock the party first', 'Lock the party before drawing names, so nobody can join or leave mid-draw.'],
  not_enough_participants: [
    409,
    'Not enough people',
    `At least ${MIN_DRAW_PARTICIPANTS} people need to be in the draw. Unlock the party to add people.`,
  ],
  participants_changed: [409, 'Someone just left', 'Someone in the draw deleted their account. Nothing was drawn: check the list and try again.'],
  not_drawn: [409, 'Not drawn yet', "Names haven't been drawn yet. You'll get an email when they are."],
}

function drawError(c: Ctx, error: DrawError, partyId: PartyId) {
  if (error === 'party_not_found') {
    return c.html(<MessagePage title="Party not found" message="That party doesn't exist, or you're not in it." />, 404)
  }
  const [status, title, message] = MESSAGES[error]
  return c.html(<MessagePage title={title} message={message} backTo={`/parties/${partyId}`} />, status)
}

drawRoutes.post('/parties/:id/lock', async (c) => {
  const partyId = partyIdParam(c)
  const result = await lockParty({ db: c.var.db }, currentActor(c), partyId)
  if (!result.ok) return drawError(c, result.error, partyId)
  if (result.value.changed) audit(c, 'party.locked', { partyId })
  return c.redirect(`/parties/${partyId}`, 303)
})

drawRoutes.post('/parties/:id/unlock', async (c) => {
  const partyId = partyIdParam(c)
  const result = await unlockParty({ db: c.var.db }, currentActor(c), partyId)
  if (!result.ok) return drawError(c, result.error, partyId)
  if (result.value.changed) audit(c, 'party.unlocked', { partyId })
  return c.redirect(`/parties/${partyId}`, 303)
})

drawRoutes.get('/parties/:id/draw', async (c) => {
  const partyId = partyIdParam(c)
  const result = await previewDraw({ db: c.var.db }, currentActor(c), partyId)
  if (!result.ok) return drawError(c, result.error, partyId)
  return c.html(<DrawConfirmPage preview={result.value} />)
})

drawRoutes.post('/parties/:id/draw', async (c) => {
  const partyId = partyIdParam(c)
  const result = await runDraw({ db: c.var.db, mailer: c.var.mailer, baseUrl: c.env.BETTER_AUTH_URL }, currentActor(c), partyId)
  // A second click, or a co-host who got there first: the draw is done either way.
  if (!result.ok && result.error === 'already_drawn') return c.redirect(`/parties/${partyId}`, 303)
  if (!result.ok) return drawError(c, result.error, partyId)
  audit(c, 'party.drawn', { partyId, participants: result.value.participants })
  return c.redirect(`/parties/${partyId}`, 303)
})

drawRoutes.get('/parties/:id/recipient', async (c) => {
  const partyId = partyIdParam(c)
  const result = await getMyRecipient({ db: c.var.db }, currentActor(c), partyId)
  if (!result.ok) return drawError(c, result.error, partyId)
  c.header('Cache-Control', 'no-store') // a secret: keep it out of shared caches and the back-forward cache
  return c.html(<RecipientPage data={result.value} />)
})
