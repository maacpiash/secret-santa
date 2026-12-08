import { Hono, type Context } from 'hono'
import type { PartyId, UserId } from '../../domain/types'
import type { AppEnv } from '../../presentation/app-env'
import { clearJoinContext, setJoinContext } from '../../presentation/cookies'
import { currentActor, requireUser } from '../../presentation/middleware'
import { MessagePage } from '../../presentation/views/message-page'
import { approveMember, type MemberActionInput } from './approve-member'
import { joinViaLink, type JoinViaLinkError } from './join-via-link'
import { previewShareLink } from './preview-share-link'
import { removeMember } from './remove-member'
import { setCoHost } from './set-co-host'
import { setParticipates } from './set-participates'
import { JoinPage } from './views'

type Ctx = Context<AppEnv>

export const membershipRoutes = new Hono<AppEnv>()

// ─── Share link: /p/:token ──────────────────────────────────────────────────

function linkError(c: Ctx, error: JoinViaLinkError) {
  switch (error) {
    case 'invalid_link':
      return c.html(
        <MessagePage title="Link not working" message="This party link doesn't work. It may have been replaced or turned off: ask the host for a new one." />,
        404,
      )
    case 'party_not_open':
      return c.html(<MessagePage title="Party closed" message="This party isn't taking new people any more." />, 410)
    case 'removed':
      return c.html(<MessagePage title="Can't join" message="You can't join this party with this link. Ask a host if you think that's a mistake." />, 403)
  }
}

membershipRoutes.get('/p/:token', async (c) => {
  const token = c.req.param('token')
  const result = await previewShareLink({ db: c.var.db }, c.var.user ? currentActor(c) : null, token)
  c.header('Cache-Control', 'no-store') // the URL holds a secret
  if (!result.ok) return linkError(c, result.error)

  const { partyId, name, membership } = result.value
  if (membership === 'removed') return linkError(c, 'removed')
  if (membership) return c.redirect(`/parties/${partyId}`)

  // Lets this browser sign up (code or Google) even though the address has no invite.
  await setJoinContext(c, { kind: 'link', token })
  return c.html(<JoinPage partyName={name} token={token} userName={c.var.user?.name ?? null} />)
})

membershipRoutes.post('/p/:token', requireUser, async (c) => {
  const result = await joinViaLink({ db: c.var.db }, currentActor(c), c.req.param('token'))
  if (!result.ok) return linkError(c, result.error)
  clearJoinContext(c) // done with it: they're in (or were already)
  return c.redirect(`/parties/${result.value.partyId}`, 303)
})

// ─── Owner actions on members ───────────────────────────────────────────────

membershipRoutes.use('/parties/:id/members/*', requireUser)

// Branded at the boundary; ids that match nothing just fail the use case's checks.
const target = (c: Ctx): MemberActionInput => ({
  partyId: c.req.param('id') as PartyId,
  userId: c.req.param('userId') as UserId,
})

const flag = async (c: Ctx, name: string) => (await c.req.parseBody())[name] === '1'

type MemberActionError =
  | 'party_not_found'
  | 'forbidden'
  | 'member_not_found'
  | 'party_not_open'
  | 'not_pending'
  | 'member_is_owner'
  | 'not_approved'
  | 'last_owner'

const MESSAGES: Record<Exclude<MemberActionError, 'not_pending'>, [status: 403 | 404 | 409, title: string, message: string]> = {
  party_not_found: [404, 'Party not found', "That party doesn't exist, or you're not in it."],
  forbidden: [403, 'Hosts only', "Only the party's hosts can do that."],
  member_not_found: [404, 'Not in the party', "That person isn't in this party."],
  party_not_open: [409, 'Party locked', "The party is locked, so who's in it can't change. Unlock it first."],
  member_is_owner: [409, "Can't remove a host", 'Make them a guest first, then remove them.'],
  not_approved: [409, 'Not approved yet', 'Approve them first.'],
  last_owner: [409, 'A party needs a host', 'Make someone else a host first.'],
}

function respond(c: Ctx, { partyId }: MemberActionInput, result: { ok: true } | { ok: false; error: MemberActionError }) {
  const back = `/parties/${partyId}`
  // 'not_pending' means they're already approved (e.g. a double-click): nothing to report.
  if (result.ok || result.error === 'not_pending') return c.redirect(back, 303)
  const [status, title, message] = MESSAGES[result.error]
  return c.html(<MessagePage title={title} message={message} backTo={back} />, status)
}

membershipRoutes.post('/parties/:id/members/:userId/approve', async (c) =>
  respond(c, target(c), await approveMember({ db: c.var.db }, currentActor(c), target(c))),
)

membershipRoutes.post('/parties/:id/members/:userId/remove', async (c) =>
  respond(c, target(c), await removeMember({ db: c.var.db }, currentActor(c), target(c))),
)

membershipRoutes.post('/parties/:id/members/:userId/co-host', async (c) => {
  const coHost = await flag(c, 'coHost')
  return respond(c, target(c), await setCoHost({ db: c.var.db }, currentActor(c), { ...target(c), coHost }))
})

membershipRoutes.post('/parties/:id/members/:userId/participates', async (c) => {
  const participates = await flag(c, 'participates')
  return respond(c, target(c), await setParticipates({ db: c.var.db }, currentActor(c), { ...target(c), participates }))
})
