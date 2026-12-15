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
import type { PartyId, UserId } from '../../domain/types'
import type { AppEnv } from '../../presentation/app-env'
import { clearJoinContext, setJoinContext } from '../../presentation/cookies'
import { audit, auditDropOut } from '../../presentation/audit'
import type { AuditEvent, AuditFields } from '../../infrastructure/log'
import { currentActor, requireUser } from '../../presentation/middleware'
import { MessagePage } from '../../presentation/views/message-page'
import { approveMember, type MemberActionInput } from './approve-member'
import { joinViaLink, type JoinViaLinkError } from './join-via-link'
import { previewShareLink } from './preview-share-link'
import { removeMember } from './remove-member'
import { setCoHost } from './set-co-host'
import { setParticipates } from './set-participates'
import { leaveParty, type LeavePartyError } from './leave-party'
import { previewLeave } from './preview-leave'
import { previewRemove } from './preview-remove'
import { JoinPage, LeavePage, RemoveMemberPage } from './views'

type Ctx = Context<AppEnv>

export const membershipRoutes = new Hono<AppEnv>()

// ─── Share link: /p/:token ──────────────────────────────────────────────────

function linkError(c: Ctx, error: JoinViaLinkError) {
	switch (error) {
		case 'invalid_link':
			return c.html(
				<MessagePage
					title="Link not working"
					message="This party link doesn't work. It may have been replaced or turned off: ask the host for a new one."
				/>,
				404
			)
		case 'party_not_open':
			return c.html(
				<MessagePage title="Party closed" message="This party isn't taking new people any more." />,
				410
			)
		case 'removed':
			return c.html(
				<MessagePage
					title="Can't join"
					message="You've left or been removed from this party, so this link won't add you back. Ask a host if you'd like to rejoin."
				/>,
				403
			)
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
	audit(c, 'party.joined_by_link', { partyId: result.value.partyId })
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

const MESSAGES: Record<
	Exclude<MemberActionError, 'not_pending'>,
	[status: 403 | 404 | 409, title: string, message: string]
> = {
	party_not_found: [404, 'Party not found', "That party doesn't exist, or you're not in it."],
	forbidden: [403, 'Hosts only', "Only the party's hosts can do that."],
	member_not_found: [404, 'Not in the party', "That person isn't in this party."],
	party_not_open: [409, 'Party locked', "The party is locked, so who's in it can't change. Unlock it first."],
	member_is_owner: [409, "Can't remove a host", 'Make them a guest first, then remove them.'],
	not_approved: [409, 'Not approved yet', 'Approve them first.'],
	last_owner: [409, 'A party needs a host', 'Make someone else a host first.'],
}

function respond(
	c: Ctx,
	{ partyId, userId }: MemberActionInput,
	result: { ok: true } | { ok: false; error: MemberActionError },
	logged: [AuditEvent, AuditFields?]
) {
	if (result.ok) audit(c, logged[0], { partyId, memberId: userId, ...logged[1] })
	const back = `/parties/${partyId}`
	// 'not_pending' means they're already approved (e.g. a double-click): nothing to report.
	if (result.ok || result.error === 'not_pending') return c.redirect(back, 303)
	const [status, title, message] = MESSAGES[result.error]
	return c.html(<MessagePage title={title} message={message} backTo={back} />, status)
}

membershipRoutes.post('/parties/:id/members/:userId/approve', async (c) =>
	respond(c, target(c), await approveMember({ db: c.var.db }, currentActor(c), target(c)), ['member.approved'])
)

// Emails go out when a removal changes the draw (the Santa takes over, or it's cancelled).
const dropOutDeps = (c: Ctx) => ({ db: c.var.db, mailer: c.var.mailer, baseUrl: c.env.BETTER_AUTH_URL })

// After the draw, removing someone changes it, so the party page links here to confirm first.
membershipRoutes.get('/parties/:id/members/:userId/remove', async (c) => {
	const input = target(c)
	const result = await previewRemove({ db: c.var.db }, currentActor(c), input)
	if (!result.ok) return respond(c, input, result, ['member.removed'])
	if (result.value.partyStatus !== 'drawn') return c.redirect(`/parties/${input.partyId}`) // a plain button before the draw
	return c.html(
		<RemoveMemberPage
			partyId={input.partyId}
			userId={input.userId}
			partyName={result.value.partyName}
			memberName={result.value.memberName}
		/>
	)
})

membershipRoutes.post('/parties/:id/members/:userId/remove', async (c) => {
	const result = await removeMember(dropOutDeps(c), currentActor(c), target(c))
	if (result.ok) auditDropOut(c, result.value.dropOut)
	return respond(c, target(c), result, ['member.removed'])
})

membershipRoutes.post('/parties/:id/members/:userId/co-host', async (c) => {
	const coHost = await flag(c, 'coHost')
	return respond(c, target(c), await setCoHost({ db: c.var.db }, currentActor(c), { ...target(c), coHost }), [
		'member.co_host_changed',
		{ coHost },
	])
})

membershipRoutes.post('/parties/:id/members/:userId/participates', async (c) => {
	const participates = await flag(c, 'participates')
	return respond(
		c,
		target(c),
		await setParticipates({ db: c.var.db }, currentActor(c), { ...target(c), participates }),
		['member.participation_changed', { participates }]
	)
})

// ─── Leaving ────────────────────────────────────────────────────────────────

membershipRoutes.use('/parties/:id/leave', requireUser)

function leaveError(c: Ctx, error: LeavePartyError, partyId: PartyId) {
	const back = `/parties/${partyId}`
	switch (error) {
		case 'party_not_found':
			return c.html(
				<MessagePage title="Party not found" message="That party doesn't exist, or you're not in it." />,
				404
			)
		case 'party_not_open':
			return c.html(
				<MessagePage
					title="Party locked"
					message="The party is locked for the draw. Ask a host to unlock it if you need to drop out."
					backTo={back}
				/>,
				409
			)
		case 'last_owner':
			return c.html(
				<MessagePage
					title="You're the only host"
					message="Make someone else a host first, then you can leave."
					backTo={back}
				/>,
				409
			)
	}
}

// A confirmation page rather than a JS confirm(): no inline scripts (see the CSP plans in the roadmap).
membershipRoutes.get('/parties/:id/leave', async (c) => {
	const partyId = c.req.param('id') as PartyId
	const result = await previewLeave({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return leaveError(c, result.error, partyId)
	if (result.value.partyStatus === 'locked') return leaveError(c, 'party_not_open', partyId)
	const { name, role, status, partyStatus } = result.value
	return c.html(
		<LeavePage
			partyId={partyId}
			name={name}
			isOwner={role === 'owner'}
			isPending={status === 'pending'}
			isDrawn={partyStatus === 'drawn'}
		/>
	)
})

membershipRoutes.post('/parties/:id/leave', async (c) => {
	const partyId = c.req.param('id') as PartyId
	const result = await leaveParty(dropOutDeps(c), currentActor(c), partyId)
	if (!result.ok) return leaveError(c, result.error, partyId)
	audit(c, 'member.left', { partyId })
	auditDropOut(c, result.value.dropOut)
	return c.redirect('/', 303)
})
