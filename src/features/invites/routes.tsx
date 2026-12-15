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
import type { PartyAccessError } from '../../application/require-party-role'
import type { InviteId, MemberRole, PartyId } from '../../domain/types'
import type { AppEnv } from '../../presentation/app-env'
import { clearJoinContext, setJoinContext } from '../../presentation/cookies'
import { formString } from '../../presentation/http'
import { audit, auditRefusal } from '../../presentation/audit'
import { currentActor, requireUser } from '../../presentation/middleware'
import { limitInviteSends } from '../../presentation/rate-limit'
import { MessagePage } from '../../presentation/views/message-page'
import { acceptInvite, type AcceptInviteError } from './accept-invite'
import { MAX_INVITES_PER_SEND, parseEmailList } from './email-list'
import { listInvites } from './list-invites'
import { previewInvite } from './preview-invite'
import { resendInvite } from './resend-invite'
import { revokeInvite } from './revoke-invite'
import { sendInvites } from './send-invites'
import { InviteLandingPage, InvitesPage, type SendNotice } from './views'

type Ctx = Context<AppEnv>

export const inviteRoutes = new Hono<AppEnv>()

const inviteDeps = (c: Ctx) => ({ db: c.var.db, mailer: c.var.mailer, baseUrl: c.env.BETTER_AUTH_URL })
const partyIdParam = (c: Ctx) => c.req.param('id') as PartyId

// ─── Owners: /parties/:id/invites ───────────────────────────────────────────

inviteRoutes.use('/parties/:id/invites', requireUser)
inviteRoutes.use('/parties/:id/invites/*', requireUser)
// Sending and resending email someone, so both count towards the host's budget (rate-limit.tsx).
inviteRoutes.use('/parties/:id/invites', limitInviteSends)
inviteRoutes.use('/parties/:id/invites/:inviteId/resend', limitInviteSends)

function ownerError(c: Ctx, error: PartyAccessError | 'party_not_open' | 'invite_not_found', partyId: PartyId) {
	const back = `/parties/${partyId}`
	switch (error) {
		case 'party_not_found':
			return c.html(
				<MessagePage title="Party not found" message="That party doesn't exist, or you're not in it." />,
				404
			)
		case 'forbidden':
			return c.html(
				<MessagePage title="Hosts only" message="Only the party's hosts can do that." backTo={back} />,
				403
			)
		case 'party_not_open':
			return c.html(
				<MessagePage
					title="Party locked"
					message="The party is locked, so nobody new can join. Unlock it first."
					backTo={`${back}/invites`}
				/>,
				409
			)
		case 'invite_not_found':
			return c.html(
				<MessagePage
					title="Invite not found"
					message="That invite has already been used or cancelled."
					backTo={`${back}/invites`}
				/>,
				404
			)
	}
}

// The counts after sending, from our own redirect: a whole number no bigger than one send can be.
const count = (c: Ctx, name: string) => {
	const n = Number(c.req.query(name))
	return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_INVITES_PER_SEND) : 0
}

inviteRoutes.get('/parties/:id/invites', async (c) => {
	const partyId = partyIdParam(c)
	const result = await listInvites({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return ownerError(c, result.error, partyId)
	const notice: SendNotice | undefined =
		c.req.query('sent') !== undefined || c.req.query('resent') !== undefined
			? {
					sent: count(c, 'sent'),
					members: count(c, 'members'),
					pending: count(c, 'pending'),
					resent: c.req.query('resent') === '1',
				}
			: undefined
	return c.html(<InvitesPage data={result.value} notice={notice} />)
})

inviteRoutes.post('/parties/:id/invites', async (c) => {
	const partyId = partyIdParam(c)
	const actor = currentActor(c)
	const form = await c.req.parseBody()
	const raw = formString(form.emails)
	const role: MemberRole = form.role === 'owner' ? 'owner' : 'guest'

	const list = parseEmailList(raw)
	const error =
		list.invalid.length > 0
			? `These don't look like email addresses: ${list.invalid.join(', ')}`
			: list.tooMany
				? `That's more than ${MAX_INVITES_PER_SEND} addresses. Send them in smaller groups.`
				: list.emails.length === 0
					? 'Enter at least one email address.'
					: undefined
	if (error) {
		const page = await listInvites({ db: c.var.db }, actor, partyId)
		if (!page.ok) return ownerError(c, page.error, partyId)
		return c.html(<InvitesPage data={page.value} form={{ emails: raw, role, error }} />, 400)
	}

	const result = await sendInvites(inviteDeps(c), actor, { partyId, emails: list.emails, role })
	if (!result.ok) return ownerError(c, result.error, partyId)
	const { invited, alreadyMembers, alreadyInvited } = result.value
	audit(c, 'invites.sent', { partyId, role, sent: invited.length })
	const q = new URLSearchParams({
		sent: `${invited.length}`,
		members: `${alreadyMembers.length}`,
		pending: `${alreadyInvited.length}`,
	})
	return c.redirect(`/parties/${partyId}/invites?${q}`, 303)
})

inviteRoutes.post('/parties/:id/invites/:inviteId/resend', async (c) => {
	const partyId = partyIdParam(c)
	const inviteId = c.req.param('inviteId') as InviteId
	const result = await resendInvite(inviteDeps(c), currentActor(c), { partyId, inviteId })
	if (!result.ok) return ownerError(c, result.error, partyId)
	audit(c, 'invite.resent', { partyId, inviteId })
	return c.redirect(`/parties/${partyId}/invites?resent=1`, 303)
})

inviteRoutes.post('/parties/:id/invites/:inviteId/revoke', async (c) => {
	const partyId = partyIdParam(c)
	const inviteId = c.req.param('inviteId') as InviteId
	const result = await revokeInvite({ db: c.var.db }, currentActor(c), { partyId, inviteId })
	if (!result.ok) return ownerError(c, result.error, partyId)
	audit(c, 'invite.revoked', { partyId, inviteId })
	return c.redirect(`/parties/${partyId}/invites`, 303)
})

// ─── Invitees: /i/:token ────────────────────────────────────────────────────

function inviteError(c: Ctx, error: AcceptInviteError) {
	switch (error) {
		case 'invalid_invite':
			return c.html(
				<MessagePage
					title="Invite not working"
					message="This invite link doesn't work. It may have been used, cancelled, or replaced by a newer one: ask the host to send it again."
				/>,
				404
			)
		case 'expired':
			return c.html(
				<MessagePage
					title="Invite expired"
					message="This invite has expired. Ask the host to send it again."
				/>,
				410
			)
		case 'party_not_open':
			return c.html(
				<MessagePage title="Party closed" message="This party isn't taking new people any more." />,
				410
			)
		case 'wrong_email':
			return c.html(
				<MessagePage
					title="Different email"
					message="This invite was sent to a different email address. Log in with that address to accept it, or ask the host to invite the address you're using."
				/>,
				403
			)
	}
}

inviteRoutes.get('/i/:token', async (c) => {
	const token = c.req.param('token')
	const result = await previewInvite({ db: c.var.db }, c.var.user ? currentActor(c) : null, token)
	c.header('Cache-Control', 'no-store') // the URL holds a secret
	if (!result.ok) return inviteError(c, result.error)
	if (result.value.viewer?.membership === 'approved') return c.redirect(`/parties/${result.value.partyId}`)

	// Lets this browser sign up (code or Google) with the invited address.
	await setJoinContext(c, { kind: 'invite', token })
	return c.html(<InviteLandingPage token={token} invite={result.value} />)
})

inviteRoutes.post('/i/:token', requireUser, async (c) => {
	const result = await acceptInvite({ db: c.var.db }, currentActor(c), c.req.param('token'))
	if (!result.ok) {
		auditRefusal(c, 'invite.refused', { reason: result.error })
		return inviteError(c, result.error)
	}
	audit(c, 'invite.accepted', { partyId: result.value.partyId })
	clearJoinContext(c)
	return c.redirect(`/parties/${result.value.partyId}`, 303)
})
