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
// Hosts send themselves a party email as they're writing it, to see it in a real inbox. It goes
// only to the host's own address, filled in with example values (sampleValues), its subject
// marked "[Test]", and its button opens the party page: there's no real invite in it. At most
// HOURLY_TEST_EMAILS an hour per host, counted in D1: the rate-limit binding only counts a minute.
import { eq, lt, sql } from 'drizzle-orm'
import { loadPartyValues, type MessageDraft } from '../../application/party-message'
import { requirePartyRole } from '../../application/require-party-role'
import { isEditable, isEmailKind } from '../../domain/party-messages'
import type { Actor, PartyId, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { messageTestSends, parties } from '../../infrastructure/data/schema'
import type { Mailer } from '../../infrastructure/email'
import { exampleEmail } from './example-email'
import type { PartyMessageError } from './update-party-message'

export const HOURLY_TEST_EMAILS = 10
const HOUR_MS = 60 * 60 * 1000

export type SendTestMessageError = PartyMessageError | 'not_an_email' | 'too_many_tests'

export async function sendTestMessage(
	{ db, mailer, baseUrl, now = () => new Date() }: { db: Db; mailer: Mailer; baseUrl: string; now?: () => Date },
	actor: Actor,
	/** `draft` comes from parseMessageForm: cleaned and checked. */
	{ partyId, draft }: { partyId: PartyId; draft: MessageDraft }
): Promise<Result<{ to: string }, SendTestMessageError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (!isEmailKind(draft.kind)) return { ok: false, error: 'not_an_email' }
	if (!isEditable(draft.kind, access.value.partyStatus)) return { ok: false, error: 'not_editable' }

	const [party, me, values] = await Promise.all([
		db
			.select({ name: parties.name, emailName: parties.emailName })
			.from(parties)
			.where(eq(parties.id, partyId))
			.get(),
		db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, actor.id)).get(),
		loadPartyValues(db, partyId),
	])
	if (!party || !me || !values) return { ok: false, error: 'party_not_found' }
	const at = now()
	if (!(await claimTestSend(db, actor, at))) return { ok: false, error: 'too_many_tests' }

	const { email } = exampleEmail(draft, { partyId, party, host: me, values, baseUrl, now: at })
	await mailer.send({ ...email, subject: `[Test] ${email.subject}` })
	return { ok: true, value: { to: me.email } }
}

/**
 * Records a test email and returns true, or returns false (recording nothing) when the host has
 * sent HOURLY_TEST_EMAILS in the last hour. One batch: rows older than an hour go, then a guarded
 * insert that only adds a row while the count is under the cap, so two at once can't both take the last.
 */
async function claimTestSend(db: Db, actor: Actor, at: Date): Promise<boolean> {
	const t = messageTestSends
	const hourAgo = at.getTime() - HOUR_MS
	const [, inserted] = await db.batch([
		db.delete(t).where(lt(t.sentAt, new Date(hourAgo))),
		db
			.insert(t)
			.select(
				sql`select ${actor.id}, ${at.getTime()} where (
          select count(*) from ${t} where ${t.userId} = ${actor.id} and ${t.sentAt} > ${hourAgo}
        ) < ${HOURLY_TEST_EMAILS}`
			)
			.returning({ userId: t.userId }),
	])
	return inserted.length === 1
}
