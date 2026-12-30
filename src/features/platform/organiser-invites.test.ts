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
// Organiser invites (send, resend, revoke, accept) and taking the role away, against local D1.
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	captureMailer,
	createTestParty,
	createUser,
	emailOf,
	inviteByEmail,
	platformOwner,
	testDb,
} from '../../../tests/fixtures'
import { canCreateParties, type Actor, type PlatformRole } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'
import { acceptInvite } from '../invites/accept-invite' // a test may reach across features
import { acceptOrganiserInvite } from './accept-organiser-invite'
import { inviteOrganiser } from './invite-organiser'
import { listOrganisers } from './list-organisers'
import { previewOrganiserInvite } from './preview-organiser-invite'
import { removeOrganiser } from './remove-organiser'
import { resendOrganiserInvite } from './resend-organiser-invite'
import { revokeOrganiserInvite } from './revoke-organiser-invite'

const BASE = 'http://localhost:8787'
const DAY = 24 * 60 * 60 * 1000

const roleOf = async (db: Db, actor: Actor) =>
	(await db.select({ role: user.role }).from(user).where(eq(user.id, actor.id)).get())?.role

/** Invites `email` as the platform owner; returns the raw token from the email, and the email. */
async function invite(db: Db, email: string, now?: () => Date) {
	const { actor } = await platformOwner(db)
	const { sent, mailer } = captureMailer()
	const result = await inviteOrganiser({ db, mailer, baseUrl: BASE, now }, actor, { email })
	if (!result.ok || result.value.outcome !== 'invited')
		throw new Error(`inviteOrganiser failed: ${JSON.stringify(result)}`)
	const token = /\/o\/([A-Za-z0-9_-]+)/.exec(sent[0].text)?.[1]
	if (!token) throw new Error('no invite link in the email')
	return { token, email: sent[0], inviteId: result.value.inviteId }
}

describe('inviting an organiser', () => {
	const db = testDb()

	it.each(['organiser', 'user'] as const)('is refused to an %s', async role => {
		const actor = await createUser(db, role)
		const { sent, mailer } = captureMailer()
		expect(await inviteOrganiser({ db, mailer, baseUrl: BASE }, actor, { email: 'someone@example.test' })).toEqual({
			ok: false,
			error: 'forbidden',
		})
		expect(sent).toEqual([])
	})

	it('emails a link that works for that address, storing only its hash', async () => {
		const address = `new-${crypto.randomUUID()}@example.test`
		const { token, email, inviteId } = await invite(db, address)
		expect(email).toMatchObject({ kind: 'organiser-invite', to: address })
		expect(email.from).toBeUndefined() // the app's own sender, not a party's
		expect(email.text).toContain(`${BASE}/o/${token}`)

		const row = await db.select().from(invites).where(eq(invites.id, inviteId)).get()
		expect(row).toMatchObject({
			kind: 'organiser',
			email: address,
			partyId: null,
			role: null,
			tokenHash: await sha256Hex(token),
		})
		expect(JSON.stringify(row)).not.toContain(token)
	})

	it("doesn't invite someone who can already create parties", async () => {
		const organiser = await createUser(db, 'organiser')
		const { actor, email } = await platformOwner(db)
		const { sent, mailer } = captureMailer()
		for (const address of [emailOf(organiser), email]) {
			expect(await inviteOrganiser({ db, mailer, baseUrl: BASE }, actor, { email: address })).toEqual({
				ok: true,
				value: { outcome: 'already_organiser' },
			})
		}
		expect(sent).toEqual([])
	})

	it('says when an invite is already out, and sends a new link once it has expired', async () => {
		const address = `twice-${crypto.randomUUID()}@example.test`
		const { actor } = await platformOwner(db)
		const start = new Date()
		const { inviteId } = await invite(db, address, () => start)

		const { sent, mailer } = captureMailer()
		const again = await inviteOrganiser({ db, mailer, baseUrl: BASE, now: () => start }, actor, { email: address })
		expect(again).toEqual({ ok: true, value: { outcome: 'already_invited' } })
		expect(sent).toEqual([])

		const later = new Date(start.getTime() + 15 * DAY)
		const renewed = await inviteOrganiser({ db, mailer, baseUrl: BASE, now: () => later }, actor, {
			email: address,
		})
		expect(renewed).toEqual({ ok: true, value: { outcome: 'invited', inviteId } }) // the same row, a new link
		expect(sent).toHaveLength(1)
	})
})

describe('resending and revoking', () => {
	const db = testDb()

	it('resend replaces the link: the old one stops working', async () => {
		const someone = await createUser(db)
		const { token, inviteId } = await invite(db, emailOf(someone))
		const { actor } = await platformOwner(db)
		const { sent, mailer } = captureMailer()
		expect(await resendOrganiserInvite({ db, mailer, baseUrl: BASE }, actor, inviteId)).toEqual({
			ok: true,
			value: null,
		})
		const fresh = /\/o\/([A-Za-z0-9_-]+)/.exec(sent[0].text)![1]
		expect(fresh).not.toBe(token)

		expect(await acceptOrganiserInvite({ db }, someone, token)).toEqual({ ok: false, error: 'invalid_invite' })
		expect(await acceptOrganiserInvite({ db }, someone, fresh)).toEqual({ ok: true, value: null })
	})

	it('revoke makes the link stop working', async () => {
		const someone = await createUser(db)
		const { token, inviteId } = await invite(db, emailOf(someone))
		const { actor } = await platformOwner(db)
		expect(await revokeOrganiserInvite({ db }, actor, inviteId)).toEqual({ ok: true, value: null })
		expect(await acceptOrganiserInvite({ db }, someone, token)).toEqual({ ok: false, error: 'invalid_invite' })
		expect(await previewOrganiserInvite({ db }, null, token)).toEqual({ ok: false, error: 'invalid_invite' })
	})

	it('are refused to anyone but the platform owner', async () => {
		const { inviteId } = await invite(db, `x-${crypto.randomUUID()}@example.test`)
		const organiser = await createUser(db, 'organiser')
		const { mailer } = captureMailer()
		expect(await resendOrganiserInvite({ db, mailer, baseUrl: BASE }, organiser, inviteId)).toEqual({
			ok: false,
			error: 'forbidden',
		})
		expect(await revokeOrganiserInvite({ db }, organiser, inviteId)).toEqual({ ok: false, error: 'forbidden' })
	})
})

describe('accepting', () => {
	const db = testDb()

	it('makes the invited person an organiser, once; a second click is fine', async () => {
		const someone = await createUser(db)
		const { token } = await invite(db, emailOf(someone))
		expect(await acceptOrganiserInvite({ db }, someone, token)).toEqual({ ok: true, value: null })
		expect(await roleOf(db, someone)).toBe('organiser')
		expect(await acceptOrganiserInvite({ db }, someone, token)).toEqual({ ok: true, value: null })
		expect(await previewOrganiserInvite({ db }, someone, token)).toMatchObject({
			ok: true,
			value: { acceptedByViewer: true },
		})
	})

	it('works only for the address it was sent to', async () => {
		const invited = await createUser(db)
		const other = await createUser(db)
		const { token } = await invite(db, emailOf(invited))
		expect(await acceptOrganiserInvite({ db }, other, token)).toEqual({ ok: false, error: 'wrong_email' })
		expect(await roleOf(db, other)).toBe('user')
		expect(await previewOrganiserInvite({ db }, other, token)).toMatchObject({
			ok: true,
			value: { viewer: { emailMatches: false } },
		})

		// Once used, it's dead for everyone else.
		await acceptOrganiserInvite({ db }, invited, token)
		expect(await acceptOrganiserInvite({ db }, other, token)).toEqual({ ok: false, error: 'invalid_invite' })
		expect(await previewOrganiserInvite({ db }, other, token)).toEqual({ ok: false, error: 'invalid_invite' })
	})

	it('refuses an expired invite', async () => {
		const someone = await createUser(db)
		const { token } = await invite(db, emailOf(someone))
		const later = () => new Date(Date.now() + 15 * DAY)
		expect(await acceptOrganiserInvite({ db, now: later }, someone, token)).toEqual({ ok: false, error: 'expired' })
		expect(await previewOrganiserInvite({ db, now: later }, null, token)).toEqual({ ok: false, error: 'expired' })
		expect(await roleOf(db, someone)).toBe('user')
	})

	it("doesn't take party invite tokens, and party invites don't take organiser tokens", async () => {
		const someone = await createUser(db)
		expect(await acceptOrganiserInvite({ db }, someone, 'not-a-token')).toEqual({
			ok: false,
			error: 'invalid_invite',
		})

		const { owner, partyId } = await createTestParty(db)
		const partyToken = await inviteByEmail(db, owner, partyId, emailOf(someone))
		expect(await acceptOrganiserInvite({ db }, someone, partyToken)).toEqual({ ok: false, error: 'invalid_invite' })

		const { token } = await invite(db, emailOf(someone))
		expect(await acceptInvite({ db }, someone, token)).toEqual({ ok: false, error: 'invalid_invite' })
		expect(await roleOf(db, someone)).toBe('user')
	})

	it('never changes the platform owner’s role', async () => {
		const { actor, email } = await platformOwner(db)
		// Inviting the platform owner is refused, so plant a live invite to their address directly.
		const token = `token-${crypto.randomUUID()}`
		await db.delete(invites).where(and(eq(invites.kind, 'organiser'), eq(invites.email, email)))
		await db.insert(invites).values({
			id: crypto.randomUUID() as never,
			kind: 'organiser',
			email,
			tokenHash: await sha256Hex(token),
			invitedBy: actor.id,
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + DAY),
		})
		expect(await acceptOrganiserInvite({ db }, actor, token)).toEqual({ ok: true, value: null })
		expect(await roleOf(db, actor)).toBe('admin')
	})

	it('loses cleanly to a revoke that lands first', async () => {
		const someone = await createUser(db)
		const { token, inviteId } = await invite(db, emailOf(someone))
		const { actor } = await platformOwner(db)
		// Both at once: whichever lands first wins, and the two never disagree.
		const [accepted, revoked] = await Promise.all([
			acceptOrganiserInvite({ db }, someone, token),
			revokeOrganiserInvite({ db }, actor, inviteId),
		])
		const role = await roleOf(db, someone)
		if (accepted.ok) {
			expect(role).toBe('organiser')
			expect(revoked).toEqual({ ok: false, error: 'invite_not_found' })
		} else {
			expect(role).toBe('user')
			expect(revoked.ok).toBe(true)
		}
	})
})

describe('listing and removing organisers', () => {
	const db = testDb()

	it('lists organisers and the invites still waiting', async () => {
		const organiser = await createUser(db, 'organiser', 'Olga Organiser')
		const waiting = `waiting-${crypto.randomUUID()}@example.test`
		await invite(db, waiting)
		const { actor } = await platformOwner(db)
		const result = await listOrganisers({ db }, actor)
		if (!result.ok) throw new Error(result.error)
		expect(result.value.organisers).toContainEqual({
			id: organiser.id,
			name: 'Olga Organiser',
			email: emailOf(organiser),
		})
		expect(result.value.organisers.every(o => o.id !== actor.id)).toBe(true) // not the platform owner
		expect(result.value.invites).toContainEqual(expect.objectContaining({ email: waiting, expired: false }))
		expect(await listOrganisers({ db }, organiser)).toEqual({ ok: false, error: 'forbidden' })
	})

	it('takes the role away from an organiser only', async () => {
		const organiser = await createUser(db, 'organiser')
		const plain = await createUser(db, 'user')
		const { actor } = await platformOwner(db)

		expect(await removeOrganiser({ db }, organiser, organiser.id)).toEqual({ ok: false, error: 'forbidden' })
		expect(await removeOrganiser({ db }, actor, organiser.id)).toEqual({ ok: true, value: null })
		const role = (await roleOf(db, organiser)) as PlatformRole
		expect(role).toBe('user')
		expect(canCreateParties(role)).toBe(false)

		expect(await removeOrganiser({ db }, actor, organiser.id)).toEqual({ ok: false, error: 'not_an_organiser' })
		expect(await removeOrganiser({ db }, actor, plain.id)).toEqual({ ok: false, error: 'not_an_organiser' })
		expect(await removeOrganiser({ db }, actor, actor.id)).toEqual({ ok: false, error: 'not_an_organiser' })
		expect(await roleOf(db, actor)).toBe('admin')
	})
})

describe('accepting an organiser invite twice at once', () => {
	const db = testDb()

	it('lets both tabs through', async () => {
		const someone = await createUser(db)
		const { token } = await invite(db, `${someone.id}@example.test`)
		const results = await Promise.all([
			acceptOrganiserInvite({ db }, someone, token),
			acceptOrganiserInvite({ db }, someone, token),
		])
		expect(results).toEqual([
			{ ok: true, value: null },
			{ ok: true, value: null },
		])
		expect(await roleOf(db, someone)).toBe('organiser')
	})
})
