import { Hono, type Context } from 'hono'
import type { PartyAccessError } from '../../application/require-party-role'
import { canCreateParties, isPlatformOwner, type PartyId } from '../../domain/types'
import type { AppEnv } from '../../presentation/app-env'
import { defaultLocalPart, sendingDomain } from '../../infrastructure/email'
import { formString } from '../../presentation/http'
import { audit } from '../../presentation/audit'
import { currentActor, requireUser } from '../../presentation/middleware'
import { inlineScriptCsp, newNonce } from '../../presentation/security-headers'
import { MessagePage } from '../../presentation/views/message-page'
import { createParty } from './create-party'
import { disableShareLink } from './disable-share-link'
import { getParty } from './get-party'
import { listMyParties } from './list-my-parties'
import { parsePartyDetails, reservedEmailNames, toPartyDetailsForm, type PartyDetailsForm } from './party-details'
import { rotateShareLink } from './rotate-share-link'
import { updateParty } from './update-party'
import { EditPartyPage, EMPTY_PARTY_FORM, HomePage, NewPartyPage, PartyPage, type EmailAddressHint } from './views'

type Ctx = Context<AppEnv>

export const partyRoutes = new Hono<AppEnv>()

partyRoutes.use('/', requireUser)
partyRoutes.use('/parties', requireUser)
partyRoutes.use('/parties/*', requireUser)

// Branded at the boundary; an id that isn't a party simply matches nothing.
const partyIdParam = (c: Ctx) => c.req.param('id') as PartyId

const readDetailsForm = async (c: Ctx): Promise<PartyDetailsForm> => {
  const form = await c.req.parseBody()
  return {
    name: formString(form.name),
    budget: formString(form.budget),
    swapDate: formString(form.swapDate),
    emailName: formString(form.emailName),
  }
}

// The address parties send from is `<emailName>@<sending domain>`; the app's own sender name is off limits.
const parseDetails = (c: Ctx, values: PartyDetailsForm) => parsePartyDetails(values, [defaultLocalPart(c.env)])

/**
 * Every response showing the new/edit form goes through here: the form has a small inline script
 * that shows the address party emails will come from as the host types, so the response gets
 * the policy that allows that script, by a nonce fresh for this response.
 */
function detailsPage(c: Ctx, page: (email: EmailAddressHint) => Parameters<Ctx['html']>[0], status: 200 | 400 = 200) {
  const nonce = newNonce()
  c.header('Content-Security-Policy', inlineScriptCsp(nonce))
  return c.html(page({ domain: sendingDomain(c.env), reserved: reservedEmailNames([defaultLocalPart(c.env)]), nonce }), status)
}

const notFound = (c: Ctx) =>
  c.html(<MessagePage title="Party not found" message="That party doesn't exist, or you're not in it." />, 404)

function accessError(c: Ctx, error: PartyAccessError | 'party_drawn' | 'party_not_open', partyId: PartyId) {
  const back = `/parties/${partyId}`
  switch (error) {
    case 'party_not_found':
      return notFound(c)
    case 'forbidden':
      return c.html(<MessagePage title="Hosts only" message="Only the party's hosts can do that." backTo={back} />, 403)
    case 'party_drawn':
      return c.html(<MessagePage title="Already drawn" message="The draw has happened, so this party can't be changed." backTo={back} />, 409)
    case 'party_not_open':
      return c.html(<MessagePage title="Party locked" message="Unlock the party before making a share link." backTo={back} />, 409)
  }
}

// ─── Home: my parties ───────────────────────────────────────────────────────

partyRoutes.get('/', async (c) => {
  const actor = currentActor(c)
  const parties = await listMyParties({ db: c.var.db }, actor)
  return c.html(
    <HomePage userName={c.var.user!.name} parties={parties} canCreate={canCreateParties(actor.role)} isPlatformOwner={isPlatformOwner(actor.role)} />,
  )
})

// ─── Create ─────────────────────────────────────────────────────────────────

partyRoutes.get('/parties/new', (c) => {
  if (!canCreateParties(currentActor(c).role)) return notFound(c) // like admin pages: don't advertise it
  return detailsPage(c, (email) => <NewPartyPage values={EMPTY_PARTY_FORM} email={email} />)
})

partyRoutes.post('/parties', async (c) => {
  const values = await readDetailsForm(c)
  const parsed = parseDetails(c, values)
  if (!parsed.ok) return detailsPage(c, (email) => <NewPartyPage values={values} errors={parsed.errors} email={email} />, 400)

  const result = await createParty({ db: c.var.db }, currentActor(c), parsed.value)
  if (!result.ok) return notFound(c)
  audit(c, 'party.created', { partyId: result.value.partyId })
  return c.redirect(`/parties/${result.value.partyId}`, 303)
})

// ─── View / edit ────────────────────────────────────────────────────────────

partyRoutes.get('/parties/:id', async (c) => {
  const result = await getParty({ db: c.var.db }, currentActor(c), partyIdParam(c))
  if (!result.ok) return notFound(c)
  return c.html(<PartyPage page={result.value} />)
})

partyRoutes.get('/parties/:id/edit', async (c) => {
  const partyId = partyIdParam(c)
  const result = await getParty({ db: c.var.db }, currentActor(c), partyId)
  if (!result.ok) return notFound(c)
  // Only for showing the form; updateParty checks again on submit.
  if (!result.value.management) return accessError(c, 'forbidden', partyId)
  if (result.value.party.status === 'drawn') return accessError(c, 'party_drawn', partyId)
  return detailsPage(c, (email) => <EditPartyPage partyId={partyId} values={toPartyDetailsForm(result.value.party)} email={email} />)
})

partyRoutes.post('/parties/:id', async (c) => {
  const partyId = partyIdParam(c)
  const values = await readDetailsForm(c)
  const parsed = parseDetails(c, values)
  if (!parsed.ok) return detailsPage(c, (email) => <EditPartyPage partyId={partyId} values={values} errors={parsed.errors} email={email} />, 400)

  const result = await updateParty({ db: c.var.db }, currentActor(c), { partyId, details: parsed.value })
  if (!result.ok) return accessError(c, result.error, partyId)
  audit(c, 'party.updated', { partyId })
  return c.redirect(`/parties/${partyId}`, 303)
})

// ─── Share link ─────────────────────────────────────────────────────────────

// Answers with the page itself instead of the usual 303: the raw token exists only in this
// response (we store its hash), and putting it in a redirect URL would leak it into history and logs.
partyRoutes.post('/parties/:id/share-link', async (c) => {
  const partyId = partyIdParam(c)
  const actor = currentActor(c)
  const result = await rotateShareLink({ db: c.var.db }, actor, partyId)
  if (!result.ok) return accessError(c, result.error, partyId)
  audit(c, 'share_link.created', { partyId })

  const page = await getParty({ db: c.var.db }, actor, partyId)
  if (!page.ok) return notFound(c)
  const link = new URL(`/p/${result.value.token}`, c.env.BETTER_AUTH_URL).toString()
  c.header('Cache-Control', 'no-store')
  return c.html(<PartyPage page={page.value} newShareLink={link} />)
})

partyRoutes.post('/parties/:id/share-link/disable', async (c) => {
  const partyId = partyIdParam(c)
  const result = await disableShareLink({ db: c.var.db }, currentActor(c), partyId)
  if (!result.ok) return accessError(c, result.error, partyId)
  audit(c, 'share_link.disabled', { partyId })
  return c.redirect(`/parties/${partyId}`, 303)
})
