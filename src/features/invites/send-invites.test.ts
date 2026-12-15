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
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMember, captureMailer, createTestParty, emailOf, setPartyStatus, testDb } from '../../../tests/fixtures'
import { invites, parties } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'
import { inviteExpiresAt } from '../../domain/invite-expiry'
import { listInvites } from './list-invites'
import { resendInvite } from './resend-invite'
import { revokeInvite } from './revoke-invite'
import { sendInvites } from './send-invites'

const db = testDb()
const baseUrl = 'http://localhost:8787'
const invitesFor = (partyId: string) =>
	db
		.select()
		.from(invites)
		.where(eq(invites.partyId, partyId as never))
		.all()

describe('sendInvites', () => {
	it('stores one hashed, expiring invite per address and emails each its own link', async () => {
		const { owner, partyId } = await createTestParty(db, 'Family Christmas')
		const { sent, mailer } = captureMailer()
		const now = new Date('2026-12-01T00:00:00Z')
		let n = 0
		const result = await sendInvites(
			{ db, mailer, baseUrl, now: () => now, newToken: () => `tok-${partyId}-${n++}` },
			owner,
			{
				partyId,
				emails: ['ann@example.com', 'bob@example.com'],
				role: 'owner',
			}
		)
		expect(result).toEqual({
			ok: true,
			value: { invited: ['ann@example.com', 'bob@example.com'], alreadyMembers: [], alreadyInvited: [] },
		})

		const rows = await invitesFor(partyId)
		expect(rows.map((r) => [r.email, r.role, r.kind, r.expiresAt])).toEqual([
			['ann@example.com', 'owner', 'party', inviteExpiresAt(now)],
			['bob@example.com', 'owner', 'party', inviteExpiresAt(now)],
		])
		const ann = rows.find((r) => r.email === 'ann@example.com')!
		expect(ann.tokenHash).toBe(await sha256Hex(`tok-${partyId}-0`))

		expect(sent.map((e) => e.to)).toEqual(['ann@example.com', 'bob@example.com'])
		expect(sent[0].subject).toContain('Family Christmas')
		expect(sent[0].text).toContain(`${baseUrl}/i/tok-${partyId}-0`)
		expect(sent[0].text).toContain('co-host')
		// From the party's own address, named after the party; the mailer adds the domain.
		expect(sent[0].from).toEqual({ localPart: 'family-christmas', name: 'Family Christmas' })
		expect(sent[0].html).toContain(`href="${baseUrl}/i/tok-${partyId}-0"`)
	})

	it('falls back to the default sender for parties without an email name', async () => {
		const { owner, partyId } = await createTestParty(db)
		await db.update(parties).set({ emailName: null }).where(eq(parties.id, partyId))
		const { sent, mailer } = captureMailer()
		await sendInvites({ db, mailer, baseUrl }, owner, { partyId, emails: ['ann@example.com'], role: 'guest' })
		expect(sent[0].from).toBeUndefined()
	})

	it('skips current members and live invites, but re-invites people who left', async () => {
		const { owner, partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const pending = await addMember(db, partyId, { status: 'pending' })
		const left = await addMember(db, partyId, { status: 'removed' })
		const { mailer } = captureMailer()
		await sendInvites({ db, mailer, baseUrl }, owner, { partyId, emails: ['dup@example.com'], role: 'guest' })

		const result = await sendInvites({ db, mailer, baseUrl }, owner, {
			partyId,
			emails: [emailOf(owner), emailOf(guest), emailOf(pending), emailOf(left), 'dup@example.com'],
			role: 'guest',
		})
		expect(result).toEqual({
			ok: true,
			value: {
				invited: [emailOf(left)],
				alreadyMembers: [emailOf(owner), emailOf(guest), emailOf(pending)],
				alreadyInvited: ['dup@example.com'],
			},
		})
	})

	it('renews an expired invite instead of skipping it', async () => {
		const { owner, partyId } = await createTestParty(db)
		const { sent, mailer } = captureMailer()
		const t0 = new Date('2026-01-01T00:00:00Z')
		await sendInvites({ db, mailer, baseUrl, now: () => t0 }, owner, {
			partyId,
			emails: ['late@example.com'],
			role: 'guest',
		})

		const later = new Date('2026-02-01T00:00:00Z')
		const result = await sendInvites({ db, mailer, baseUrl, now: () => later }, owner, {
			partyId,
			emails: ['late@example.com'],
			role: 'guest',
		})
		expect(result.ok && result.value.invited).toEqual(['late@example.com'])
		const rows = await invitesFor(partyId)
		expect(rows).toHaveLength(1)
		expect(rows[0].expiresAt).toEqual(inviteExpiresAt(later))
		expect(sent).toHaveLength(2)
	})

	it('is for owners of open parties', async () => {
		const { owner, partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const { sent, mailer } = captureMailer()
		const input = { partyId, emails: ['x@example.com'], role: 'guest' as const }
		expect(await sendInvites({ db, mailer, baseUrl }, guest, input)).toEqual({ ok: false, error: 'forbidden' })
		await setPartyStatus(db, partyId, 'locked')
		expect(await sendInvites({ db, mailer, baseUrl }, owner, input)).toEqual({ ok: false, error: 'party_not_open' })
		expect(sent).toEqual([])
		expect(await invitesFor(partyId)).toEqual([])
	})
})

describe('resendInvite / revokeInvite / listInvites', () => {
	it('resend replaces the link and the expiry; revoke cancels; the list shows what is waiting', async () => {
		const { owner, partyId } = await createTestParty(db)
		const { sent, mailer } = captureMailer()
		const t0 = new Date('2026-01-01T00:00:00Z')
		let n = 0
		await sendInvites({ db, mailer, baseUrl, now: () => t0, newToken: () => `first-${partyId}-${n++}` }, owner, {
			partyId,
			emails: ['ann@example.com', 'bob@example.com'],
			role: 'guest',
		})
		const [ann, bob] = (await invitesFor(partyId)).sort((a, b) => a.email.localeCompare(b.email))

		const page = await listInvites({ db, now: () => new Date('2026-02-01T00:00:00Z') }, owner, partyId)
		expect(page.ok && page.value.invites.map((i) => [i.email, i.expired])).toEqual(
			expect.arrayContaining([
				['ann@example.com', true],
				['bob@example.com', true],
			])
		)

		const t1 = new Date('2026-02-01T00:00:00Z')
		expect(
			await resendInvite({ db, mailer, baseUrl, now: () => t1, newToken: () => `second-${partyId}` }, owner, {
				partyId,
				inviteId: ann.id,
			})
		).toEqual({
			ok: true,
			value: null,
		})
		const annAfter = (await invitesFor(partyId)).find((r) => r.id === ann.id)!
		expect(annAfter.tokenHash).toBe(await sha256Hex(`second-${partyId}`))
		expect(annAfter.expiresAt).toEqual(inviteExpiresAt(t1))
		expect(sent.at(-1)?.text).toContain(`/i/second-${partyId}`)

		expect(await revokeInvite({ db }, owner, { partyId, inviteId: bob.id })).toEqual({ ok: true, value: null })
		expect(await revokeInvite({ db }, owner, { partyId, inviteId: bob.id })).toEqual({
			ok: false,
			error: 'invite_not_found',
		})
		expect(await resendInvite({ db, mailer, baseUrl }, owner, { partyId, inviteId: bob.id })).toEqual({
			ok: false,
			error: 'invite_not_found',
		})

		const after = await listInvites({ db }, owner, partyId)
		expect(after.ok && after.value.invites.map((i) => i.email)).toEqual(['ann@example.com'])
	})

	it('are for owners only', async () => {
		const { owner, partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const { mailer } = captureMailer()
		await sendInvites({ db, mailer, baseUrl }, owner, { partyId, emails: ['ann@example.com'], role: 'guest' })
		const [invite] = await invitesFor(partyId)
		expect(await resendInvite({ db, mailer, baseUrl }, guest, { partyId, inviteId: invite.id })).toEqual({
			ok: false,
			error: 'forbidden',
		})
		expect(await revokeInvite({ db }, guest, { partyId, inviteId: invite.id })).toEqual({
			ok: false,
			error: 'forbidden',
		})
		expect(await listInvites({ db }, guest, partyId)).toEqual({ ok: false, error: 'forbidden' })
	})
})
