/*
 * Secret Santa: a web app for running Secret Santa gift swaps, with private draws.
 * Copyright (C) 2026  Mohammad Abdul Ahad Chowdhury
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */
import { Hono, type Context } from 'hono'
import type { InviteId, UserId } from '../../domain/types'
import { normalizeEmail } from '../../infrastructure/auth/create-auth'
import type { AppEnv } from '../../presentation/app-env'
import { audit, auditRefusal } from '../../presentation/audit'
import { clearJoinContext, setJoinContext } from '../../presentation/cookies'
import { formString, looksLikeEmail } from '../../presentation/http'
import { currentActor, requirePlatformRole, requireUser } from '../../presentation/middleware'
import { limitInviteSendsFrom } from '../../presentation/rate-limit'
import { MessagePage } from '../../presentation/views/message-page'
import { acceptOrganiserInvite, type AcceptOrganiserInviteError } from './accept-organiser-invite'
import { inviteOrganiser } from './invite-organiser'
import { listOrganisers } from './list-organisers'
import { platformOverview } from './platform-overview'
import { previewOrganiserInvite } from './preview-organiser-invite'
import { removeOrganiser } from './remove-organiser'
import { resendOrganiserInvite } from './resend-organiser-invite'
import { revokeOrganiserInvite } from './revoke-organiser-invite'
import {
	OrganiserInviteLandingPage,
	OrganisersPage,
	ORGANISER_NOTICES,
	OverviewPage,
	RemoveOrganiserPage,
	type OrganiserNotice,
} from './views'

type Ctx = Context<AppEnv>

export const platformRoutes = new Hono<AppEnv>()

const deps = (c: Ctx) => ({ db: c.var.db, mailer: c.var.mailer, baseUrl: c.env.BETTER_AUTH_URL })
const ORGANISERS = '/platform/organisers'

// ─── The platform owner: /platform ──────────────────────────────────────────

// Everyone else gets a 404, as if the pages weren't there. The use cases check the role again.
platformRoutes.use('/platform', requirePlatformRole('admin'))
platformRoutes.use('/platform/*', requirePlatformRole('admin'))
// Inviting and resending email someone: the same per-account budget as party invites (rate-limit.tsx).
const limitSends = limitInviteSendsFrom(() => ORGANISERS)
platformRoutes.use(`${ORGANISERS}/invite`, limitSends)
platformRoutes.use(`${ORGANISERS}/invites/:inviteId/resend`, limitSends)

// Only reachable by the platform owner, so a refusal from a use case means the role changed mid-request.
const notFound = (c: Ctx) => c.html(<MessagePage title="Not found" message="There's nothing here." />, 404)

platformRoutes.get('/platform', async (c) => {
	const result = await platformOverview({ db: c.var.db }, currentActor(c))
	if (!result.ok) return notFound(c)
	return c.html(<OverviewPage data={result.value} />)
})

platformRoutes.get(ORGANISERS, async (c) => {
	const result = await listOrganisers({ db: c.var.db }, currentActor(c))
	if (!result.ok) return notFound(c)
	const done = c.req.query('done')
	const notice = done !== undefined && Object.hasOwn(ORGANISER_NOTICES, done) ? (done as OrganiserNotice) : undefined
	return c.html(<OrganisersPage data={result.value} notice={notice} />)
})

platformRoutes.post(`${ORGANISERS}/invite`, async (c) => {
	const actor = currentActor(c)
	const raw = formString((await c.req.parseBody()).email)
	const email = normalizeEmail(raw)
	if (!looksLikeEmail(email)) {
		const page = await listOrganisers({ db: c.var.db }, actor)
		if (!page.ok) return notFound(c)
		const error = raw ? "That doesn't look like an email address." : 'Enter an email address.'
		return c.html(<OrganisersPage data={page.value} form={{ email: raw, error }} />, 400)
	}

	const result = await inviteOrganiser(deps(c), actor, { email })
	if (!result.ok) return notFound(c)
	if (result.value.outcome === 'invited') audit(c, 'organiser_invite.sent', { inviteId: result.value.inviteId })
	return c.redirect(`${ORGANISERS}?done=${result.value.outcome}`, 303)
})

const inviteGone = (c: Ctx) =>
	c.html(
		<MessagePage
			title="Invite not found"
			message="That invite has already been used or cancelled."
			backTo={ORGANISERS}
		/>,
		404
	)

platformRoutes.post(`${ORGANISERS}/invites/:inviteId/resend`, async (c) => {
	const inviteId = c.req.param('inviteId') as InviteId
	const result = await resendOrganiserInvite(deps(c), currentActor(c), inviteId)
	if (!result.ok) return result.error === 'forbidden' ? notFound(c) : inviteGone(c)
	audit(c, 'organiser_invite.resent', { inviteId })
	return c.redirect(`${ORGANISERS}?done=resent`, 303)
})

platformRoutes.post(`${ORGANISERS}/invites/:inviteId/revoke`, async (c) => {
	const inviteId = c.req.param('inviteId') as InviteId
	const result = await revokeOrganiserInvite({ db: c.var.db }, currentActor(c), inviteId)
	if (!result.ok) return result.error === 'forbidden' ? notFound(c) : inviteGone(c)
	audit(c, 'organiser_invite.revoked', { inviteId })
	return c.redirect(`${ORGANISERS}?done=revoked`, 303)
})

const notAnOrganiser = (c: Ctx) =>
	c.html(
		<MessagePage
			title="Not an organiser"
			message="That person isn't an organiser (any more)."
			backTo={ORGANISERS}
		/>,
		404
	)

// The confirmation page, for browsers without the Popover API.
platformRoutes.get(`${ORGANISERS}/:userId/remove`, async (c) => {
	const result = await listOrganisers({ db: c.var.db }, currentActor(c))
	if (!result.ok) return notFound(c)
	const organiser = result.value.organisers.find((o) => o.id === c.req.param('userId'))
	if (!organiser) return notAnOrganiser(c)
	return c.html(<RemoveOrganiserPage organiser={organiser} />)
})

platformRoutes.post(`${ORGANISERS}/:userId/remove`, async (c) => {
	const userId = c.req.param('userId') as UserId
	const result = await removeOrganiser({ db: c.var.db }, currentActor(c), userId)
	if (!result.ok) return result.error === 'forbidden' ? notFound(c) : notAnOrganiser(c)
	audit(c, 'organiser.removed', { organiserId: userId })
	return c.redirect(`${ORGANISERS}?done=removed`, 303)
})

// ─── Invitees: /o/:token ────────────────────────────────────────────────────

function inviteError(c: Ctx, error: AcceptOrganiserInviteError) {
	switch (error) {
		case 'invalid_invite':
			return c.html(
				<MessagePage
					title="Invite not working"
					message="This invite link doesn't work. It may have been used, cancelled, or replaced by a newer one: ask for it to be sent again."
				/>,
				404
			)
		case 'expired':
			return c.html(
				<MessagePage title="Invite expired" message="This invite has expired. Ask for it to be sent again." />,
				410
			)
		case 'wrong_email':
			return c.html(
				<MessagePage
					title="Different email"
					message="This invite was sent to a different email address. Log in with that address to accept it, or ask for an invite to the address you're using."
				/>,
				403
			)
	}
}

platformRoutes.get('/o/:token', async (c) => {
	const token = c.req.param('token')
	const result = await previewOrganiserInvite({ db: c.var.db }, c.var.user ? currentActor(c) : null, token)
	c.header('Cache-Control', 'no-store') // the URL holds a secret
	if (!result.ok) return inviteError(c, result.error)
	if (result.value.acceptedByViewer) return c.redirect('/')

	// Lets this browser sign up (code or Google) with the invited address.
	await setJoinContext(c, { kind: 'invite', token })
	return c.html(<OrganiserInviteLandingPage token={token} invite={result.value} />)
})

platformRoutes.post('/o/:token', requireUser, async (c) => {
	const result = await acceptOrganiserInvite({ db: c.var.db }, currentActor(c), c.req.param('token'))
	if (!result.ok) {
		auditRefusal(c, 'organiser_invite.refused', { reason: result.error })
		return inviteError(c, result.error)
	}
	audit(c, 'organiser_invite.accepted')
	clearJoinContext(c)
	return c.redirect('/', 303)
})
