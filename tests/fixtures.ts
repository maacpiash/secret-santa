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
// Seed helpers for tests that run against D1. Every row gets fresh ids and emails, so tests
// don't depend on each other whether or not storage is shared between them.
import { env } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import type { Actor, MemberRole, MemberStatus, PartyId, PartyStatus, PlatformRole, UserId } from '../src/domain/types'
import { user } from '../src/infrastructure/data/auth-schema'
import { getDb, type Db } from '../src/infrastructure/data/client'
import { assignments, parties, partyMembers } from '../src/infrastructure/data/schema'
import { createParty } from '../src/features/parties/create-party'
import { toEmailName } from '../src/features/parties/party-details'
import { rotateShareLink } from '../src/features/parties/rotate-share-link'
import { sendInvites } from '../src/features/invites/send-invites'
import { lockParty } from '../src/features/draw/lock-party'
import { runDraw } from '../src/features/draw/run-draw'
import type { Email, Mailer } from '../src/infrastructure/email'
import { createAuth } from '../src/infrastructure/auth/create-auth'
import { SITEVERIFY_URL } from '../src/infrastructure/security/turnstile'
import { vi } from 'vitest'

export const testDb = (): Db => getDb(env.DB)

export async function createUser(db: Db, role: PlatformRole = 'user', name = 'Test User'): Promise<Actor> {
	const id = crypto.randomUUID() as UserId
	await db.insert(user).values({ id, name, email: `${id}@example.test`, emailVerified: true, role })
	return { id, role }
}

/**
 * The platform owner (the one 'admin'), made on first use. There can only be one, so tests that
 * share storage share it too; `email` is theirs whoever made them.
 */
export async function platformOwner(db: Db): Promise<{ actor: Actor; email: string }> {
	const existing = await db.select({ id: user.id, email: user.email }).from(user).where(eq(user.role, 'admin')).get()
	if (existing) return { actor: { id: existing.id as UserId, role: 'admin' }, email: existing.email }
	const actor = await createUser(db, 'admin', 'Pat Platform')
	return { actor, email: emailOf(actor) }
}

/** A party created through the real use case, owned by a fresh organiser. */
export async function createTestParty(db: Db, name = 'Office party') {
	const owner = await createUser(db, 'organiser', 'Olive Owner')
	const result = await createParty({ db }, owner, {
		name,
		budgetCents: 5000,
		swapDate: null,
		emailName: toEmailName(name),
	})
	if (!result.ok) throw new Error(`createParty failed: ${result.error}`)
	return { owner, partyId: result.value.partyId }
}

export async function addMember(
	db: Db,
	partyId: PartyId,
	opts: { role?: MemberRole; status?: MemberStatus; name?: string } = {}
): Promise<Actor> {
	const member = await createUser(db, 'user', opts.name ?? 'Gus Guest')
	const status = opts.status ?? 'approved'
	await db.insert(partyMembers).values({
		partyId,
		userId: member.id,
		role: opts.role ?? 'guest',
		status,
		source: 'link',
		joinedAt: new Date(),
		approvedAt: status === 'approved' ? new Date() : null,
	})
	return member
}

/** Jumps a party's status directly, for setting up a scenario (no triggers guard `parties`). */
export async function setPartyStatus(db: Db, partyId: PartyId, status: PartyStatus) {
	await db.update(parties).set({ status }).where(eq(parties.id, partyId))
}

/**
 * A party with `size` people in the draw: the owner plus guests named Guest 1, Guest 2, …
 * Left open; lock it with lockParty (or setPartyStatus) to draw.
 */
export async function createPartyOf(db: Db, size: number, name = 'Office party') {
	const party = await createTestParty(db, name)
	const guests: Actor[] = []
	for (let i = 1; i < size; i++) guests.push(await addMember(db, party.partyId, { name: `Guest ${i}` }))
	return { ...party, guests, everyone: [party.owner, ...guests] }
}

/** A drawn party of `size` people, through the real lock and draw. */
export async function createDrawnPartyOf(db: Db, size: number, name = 'Office party') {
	const party = await createPartyOf(db, size, name)
	const locked = await lockParty({ db }, party.owner, party.partyId)
	const drawn = await runDraw(
		{ db, mailer: captureMailer().mailer, baseUrl: 'http://localhost:8787' },
		party.owner,
		party.partyId
	)
	if (!locked.ok || !drawn.ok) throw new Error('draw failed')
	return party
}

/** Every pairing in a party, as a giver → recipient map. Tests only: the app never lists them. */
export async function pairingsOf(db: Db, partyId: PartyId) {
	const rows = await db.select().from(assignments).where(eq(assignments.partyId, partyId)).all()
	return new Map(rows.map((r) => [r.giverId, r.recipientId]))
}

/** True when `pairs` is one gift loop through exactly `people`: everyone gives and receives once, nobody to themselves. */
export function isOneLoop(pairs: Map<UserId, UserId>, people: UserId[]) {
	if (pairs.size !== people.length || new Set(pairs.values()).size !== people.length) return false
	if (!people.every((p) => pairs.has(p))) return false
	let at = people[0]
	for (let i = 0; i < people.length; i++) at = pairs.get(at)!
	const seen = new Set<UserId>()
	for (let i = 0, p = people[0]; i < people.length; i++, p = pairs.get(p)!) seen.add(p)
	return at === people[0] && seen.size === people.length
}

/** A party with a known share-link token. */
export async function createPartyWithShareLink(db: Db, name = 'Office party') {
	const party = await createTestParty(db, name)
	const token = `token-${crypto.randomUUID()}`
	const result = await rotateShareLink({ db, newToken: () => token }, party.owner, party.partyId)
	if (!result.ok) throw new Error(`rotateShareLink failed: ${result.error}`)
	return { ...party, token }
}

export async function getMember(db: Db, partyId: PartyId, userId: UserId) {
	return db
		.select()
		.from(partyMembers)
		.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))
		.get()
}

/** A mailer that keeps what it was asked to send. */
export function captureMailer() {
	const sent: Email[] = []
	return { sent, mailer: { send: async (email: Email) => void sent.push(email) } satisfies Mailer }
}

/** The email address fixtures give a user (see createUser). */
export const emailOf = (actor: Actor) => `${actor.id}@example.test`

/** Invites `email` to the party through the real use case; returns the raw token from the email. */
export async function inviteByEmail(db: Db, owner: Actor, partyId: PartyId, email: string, role: MemberRole = 'guest') {
	const { sent, mailer } = captureMailer()
	const result = await sendInvites({ db, mailer, baseUrl: 'http://localhost:8787' }, owner, {
		partyId,
		emails: [email],
		role,
	})
	if (!result.ok || result.value.invited.length !== 1)
		throw new Error(`inviteByEmail failed: ${JSON.stringify(result)}`)
	const token = /\/i\/([A-Za-z0-9_-]+)/.exec(sent[0].text)?.[1]
	if (!token) throw new Error('no invite link in the email')
	return token
}

/**
 * Logs `email` in through Better Auth's real code flow (signing up if new; the sign-up gate is
 * opened for this) and returns the session as a `Cookie` header value.
 */
export async function sessionCookie(email: string, name = 'Test User'): Promise<string> {
	const { sent, mailer } = captureMailer()
	const auth = createAuth(env, { ctx: { waitUntil: () => {} }, mailer, canSignUp: async () => true })
	await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } })
	const otp = /\b(\d{6})\b/.exec(sent.at(-1)?.text ?? '')?.[1]
	if (!otp) throw new Error('no code in the email')
	const res = await auth.api.signInEmailOTP({ body: { email, otp, name }, asResponse: true })
	const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0])
	if (!cookies.some((c) => c.includes('session_token='))) throw new Error(`login failed: ${res.status}`)
	return cookies.join('; ')
}

/** Turnstile's answer for a solved widget, on the test deployment (BETTER_AUTH_URL is localhost). */
export const TURNSTILE_PASS = { success: true, hostname: 'localhost', action: 'login', 'error-codes': [] }

/**
 * Stands in for Turnstile's siteverify; other fetches go through. `answer` gets the form we sent
 * and returns the JSON (or a Response) to answer with. Undo with vi.restoreAllMocks().
 */
/** The form a fetch sent: the Turnstile check sends URLSearchParams, and a string would do too. */
export const formBody = (init: RequestInit | undefined) =>
	init?.body instanceof URLSearchParams
		? init.body
		: new URLSearchParams(typeof init?.body === 'string' ? init.body : '')

export function fakeSiteverify(answer: (sent: URLSearchParams) => object | Response = () => TURNSTILE_PASS) {
	const realFetch = globalThis.fetch
	return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
		const url = input instanceof Request ? input.url : String(input)
		if (url !== SITEVERIFY_URL) return realFetch(input, init)
		const reply = answer(formBody(init))
		return reply instanceof Response ? reply : Response.json(reply)
	})
}
