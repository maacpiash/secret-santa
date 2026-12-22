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
// Domain tables. Better Auth's tables (user, session, account, verification) live in ./auth-schema.ts.
// Conventions: IDs are TEXT, timestamps are INTEGER unix ms, emails are stored trimmed + lowercased,
// secret tokens are stored only as SHA-256 hex hashes. Rows are never hard-deleted except via party deletion
// (and account deletion), apart from login_email_requests and message_test_sends, which only keep recent
// rows, and party_messages, deleted when a host goes back to the default message.

import { sql } from 'drizzle-orm'
import {
	sqliteTable,
	text,
	integer,
	primaryKey,
	foreignKey,
	uniqueIndex,
	index,
	check,
	type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core'
import { user } from './auth-schema'
import {
	PARTY_STATUSES,
	MEMBER_ROLES,
	MEMBER_STATUSES,
	MEMBER_SOURCES,
	INVITE_KINDS,
	PARTY_MESSAGE_KINDS,
	type PartyId,
	type UserId,
	type InviteId,
	type IsoDate,
} from '../../domain/types'

/** CHECK (col IN ('a', 'b')) built from the same tuple the TypeScript union comes from. */
const oneOf = (col: AnySQLiteColumn, values: readonly string[]) =>
	sql`${col} in (${sql.raw(values.map(v => `'${v}'`).join(', '))})`

const ms = (name: string) => integer(name, { mode: 'timestamp_ms' })

// ─── parties ────────────────────────────────────────────────────────────────

export const parties = sqliteTable(
	'parties',
	{
		id: text('id').$type<PartyId>().primaryKey(),
		name: text('name').notNull(),
		status: text('status', { enum: PARTY_STATUSES }).notNull().default('open'),
		budgetCents: integer('budget_cents'),
		currency: text('currency').notNull().default('AUD'),
		swapDate: text('swap_date').$type<IsoDate>(),
		/**
		 * Local part of the address party emails come from: `<email_name>@<sending domain>`.
		 * Set when the party is created; NULL (older parties) = the app's default sender.
		 * Validated in the app (party-details.ts), not with a CHECK: adding a table-level CHECK
		 * makes SQLite rebuild the table, and dropping `parties` would cascade to every member row.
		 */
		emailName: text('email_name'),
		/** Hash of the shareable join link's token. NULL = share link disabled. Rotating it kills the old link. */
		joinTokenHash: text('join_token_hash'),
		/** Audit only — ownership lives in party_members.role. */
		createdBy: text('created_by')
			.$type<UserId>()
			.notNull()
			.references(() => user.id),
		createdAt: ms('created_at').notNull(),
		lockedAt: ms('locked_at'),
		drawnAt: ms('drawn_at'),
		drawnBy: text('drawn_by')
			.$type<UserId>()
			.references(() => user.id),
	},
	t => [
		uniqueIndex('parties_join_token_hash_uq').on(t.joinTokenHash),
		check('parties_status_ck', oneOf(t.status, PARTY_STATUSES)),
		check('parties_budget_ck', sql`${t.budgetCents} is null or ${t.budgetCents} >= 0`),
		// `is` (not `=`) so an invalid date, where date() returns NULL, fails instead of slipping through.
		check('parties_swap_date_ck', sql`${t.swapDate} is date(${t.swapDate})`),
	]
)

// ─── invites ────────────────────────────────────────────────────────────────

export const invites = sqliteTable(
	'invites',
	{
		id: text('id').$type<InviteId>().primaryKey(),
		kind: text('kind', { enum: INVITE_KINDS }).notNull(),
		/** Set for 'party' invites, NULL for 'organiser' invites. */
		partyId: text('party_id')
			.$type<PartyId>()
			.references(() => parties.id, { onDelete: 'cascade' }),
		/** Role granted in the party: 'guest', or 'owner' for a co-host. NULL for 'organiser' invites. */
		role: text('role', { enum: MEMBER_ROLES }),
		email: text('email').notNull(),
		tokenHash: text('token_hash').notNull(),
		invitedBy: text('invited_by')
			.$type<UserId>()
			.notNull()
			.references(() => user.id),
		createdAt: ms('created_at').notNull(),
		expiresAt: ms('expires_at').notNull(),
		acceptedAt: ms('accepted_at'),
		acceptedBy: text('accepted_by')
			.$type<UserId>()
			.references(() => user.id),
		revokedAt: ms('revoked_at'),
	},
	t => [
		uniqueIndex('invites_token_hash_uq').on(t.tokenHash),
		// At most one open invite (not accepted or revoked) per email per party, and per email for organiser invites.
		uniqueIndex('invites_live_party_uq')
			.on(t.partyId, t.email)
			.where(sql`kind = 'party' and accepted_at is null and revoked_at is null`),
		uniqueIndex('invites_live_organiser_uq')
			.on(t.email)
			.where(sql`kind = 'organiser' and accepted_at is null and revoked_at is null`),
		check('invites_kind_ck', oneOf(t.kind, INVITE_KINDS)),
		check(
			'invites_shape_ck',
			// Explicit `is not null`: a CHECK that evaluates to NULL passes in SQLite.
			sql`(${t.kind} = 'party' and ${t.partyId} is not null and ${t.role} is not null and ${t.role} in ('owner', 'guest'))
       or (${t.kind} = 'organiser' and ${t.partyId} is null and ${t.role} is null)`
		),
		check('invites_email_ck', sql`${t.email} = lower(trim(${t.email}))`),
	]
)

// ─── party_members ──────────────────────────────────────────────────────────

export const partyMembers = sqliteTable(
	'party_members',
	{
		partyId: text('party_id')
			.$type<PartyId>()
			.notNull()
			.references(() => parties.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.$type<UserId>()
			.notNull()
			.references(() => user.id),
		role: text('role', { enum: MEMBER_ROLES }).notNull().default('guest'),
		status: text('status', { enum: MEMBER_STATUSES }).notNull().default('pending'),
		/** Hosts can run a party without being in the draw. */
		participates: integer('participates', { mode: 'boolean' }).notNull().default(true),
		source: text('source', { enum: MEMBER_SOURCES }).notNull(),
		inviteId: text('invite_id')
			.$type<InviteId>()
			.references(() => invites.id),
		joinedAt: ms('joined_at').notNull(),
		approvedAt: ms('approved_at'),
		approvedBy: text('approved_by')
			.$type<UserId>()
			.references(() => user.id),
		removedAt: ms('removed_at'),
	},
	t => [
		primaryKey({ columns: [t.partyId, t.userId] }),
		index('party_members_user_idx').on(t.userId), // "my parties"
		check('party_members_role_ck', oneOf(t.role, MEMBER_ROLES)),
		check('party_members_status_ck', oneOf(t.status, MEMBER_STATUSES)),
		check('party_members_source_ck', oneOf(t.source, MEMBER_SOURCES)),
		// Owners are always approved; to remove an owner, demote them first.
		check('party_members_owner_ck', sql`${t.role} <> 'owner' or ${t.status} = 'approved'`),
	]
)

// ─── assignments ────────────────────────────────────────────────────────────
// Never exposed as a list in any UI — each user only ever reads the row where giver_id = their id.

export const assignments = sqliteTable(
	'assignments',
	{
		partyId: text('party_id')
			.$type<PartyId>()
			.notNull()
			.references(() => parties.id, { onDelete: 'cascade' }),
		giverId: text('giver_id').$type<UserId>().notNull(),
		recipientId: text('recipient_id').$type<UserId>().notNull(),
		createdAt: ms('created_at').notNull(),
	},
	t => [
		primaryKey({ columns: [t.partyId, t.giverId] }),
		uniqueIndex('assignments_recipient_uq').on(t.partyId, t.recipientId), // everyone receives exactly once
		check('assignments_not_self_ck', sql`${t.giverId} <> ${t.recipientId}`),
		foreignKey({
			name: 'assignments_giver_fk',
			columns: [t.partyId, t.giverId],
			foreignColumns: [partyMembers.partyId, partyMembers.userId],
		}).onDelete('cascade'),
		foreignKey({
			name: 'assignments_recipient_fk',
			columns: [t.partyId, t.recipientId],
			foreignColumns: [partyMembers.partyId, partyMembers.userId],
		}).onDelete('cascade'),
	]
)

// ─── exclusions ─────────────────────────────────────────────────────────────
// Pairs of people in a party who mustn't draw each other (e.g. a couple), set by hosts while the
// party is open. One row per pair, the smaller user id first, so it works both ways and can't be
// stored twice. Hosts-only: knowing who someone can't draw narrows down who drew you.

export const exclusions = sqliteTable(
	'exclusions',
	{
		partyId: text('party_id')
			.$type<PartyId>()
			.notNull()
			.references(() => parties.id, { onDelete: 'cascade' }),
		userA: text('user_a').$type<UserId>().notNull(),
		userB: text('user_b').$type<UserId>().notNull(),
		createdAt: ms('created_at').notNull(),
	},
	t => [
		primaryKey({ columns: [t.partyId, t.userA, t.userB] }),
		index('exclusions_user_b_idx').on(t.partyId, t.userB), // for the cascade from party_members
		check('exclusions_order_ck', sql`${t.userA} < ${t.userB}`),
		// Both must be in the party; deleting a member row (account deletion) takes their pairs with it.
		foreignKey({
			name: 'exclusions_user_a_fk',
			columns: [t.partyId, t.userA],
			foreignColumns: [partyMembers.partyId, partyMembers.userId],
		}).onDelete('cascade'),
		foreignKey({
			name: 'exclusions_user_b_fk',
			columns: [t.partyId, t.userB],
			foreignColumns: [partyMembers.partyId, partyMembers.userId],
		}).onDelete('cascade'),
	]
)

// ─── login_email_requests ───────────────────────────────────────────────────
// One row per login-email request (code or magic link) that got past the bot check, for the daily
// cap per address (features/auth/login-email-cap.ts). Counted whether or not an email was sent, so
// the cap can't reveal who has an account. Only a SHA-256 hash of the address is kept, never the
// address, and rows older than a day are deleted as new ones come in.

export const loginEmailRequests = sqliteTable(
	'login_email_requests',
	{
		addressHash: text('address_hash').notNull(),
		requestedAt: ms('requested_at').notNull(),
	},
	t => [
		index('login_email_requests_address_idx').on(t.addressHash, t.requestedAt),
		index('login_email_requests_time_idx').on(t.requestedAt),
	]
)

// ─── party_messages ─────────────────────────────────────────────────────────
// A party's own wording for a message (domain/party-messages.ts). No row: the default. Hosts write
// it; other people read it, so body_html is only ever stored cleaned (infrastructure/content/).

export const partyMessages = sqliteTable(
	'party_messages',
	{
		partyId: text('party_id')
			.$type<PartyId>()
			.notNull()
			.references(() => parties.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: PARTY_MESSAGE_KINDS }).notNull(),
		/** Plain text with `{{placeholders}}`. Emails only. */
		subject: text('subject'),
		/** The button's words; the app sets where it goes. Emails only. */
		buttonLabel: text('button_label'),
		/** Cleaned HTML, placeholders written `{{name}}`. */
		bodyHtml: text('body_html').notNull(),
		updatedAt: ms('updated_at').notNull(),
		/** Who saved it last. NULL once they delete their account. */
		updatedBy: text('updated_by')
			.$type<UserId>()
			.references(() => user.id, { onDelete: 'set null' }),
	},
	t => [
		primaryKey({ columns: [t.partyId, t.kind] }),
		check('party_messages_kind_ck', oneOf(t.kind, PARTY_MESSAGE_KINDS)),
		check(
			'party_messages_shape_ck',
			// Explicit `is not null`: a CHECK that evaluates to NULL passes in SQLite.
			sql`(${t.kind} = 'reveal_page' and ${t.subject} is null and ${t.buttonLabel} is null)
       or (${t.kind} <> 'reveal_page' and ${t.subject} is not null and ${t.buttonLabel} is not null)`
		),
	]
)

// ─── message_test_sends ─────────────────────────────────────────────────────
// One row per test email a host sends themselves from the message editor, for the hourly cap
// (features/parties/send-test-message.ts). Rows older than an hour are deleted as new ones come in.

export const messageTestSends = sqliteTable(
	'message_test_sends',
	{
		userId: text('user_id')
			.$type<UserId>()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		sentAt: ms('sent_at').notNull(),
	},
	t => [
		index('message_test_sends_user_idx').on(t.userId, t.sentAt),
		index('message_test_sends_time_idx').on(t.sentAt),
	]
)

// ─── Row types ──────────────────────────────────────────────────────────────

export type Party = typeof parties.$inferSelect
export type NewParty = typeof parties.$inferInsert
export type Invite = typeof invites.$inferSelect
export type NewInvite = typeof invites.$inferInsert
export type PartyMember = typeof partyMembers.$inferSelect
export type NewPartyMember = typeof partyMembers.$inferInsert
export type Assignment = typeof assignments.$inferSelect
export type NewAssignment = typeof assignments.$inferInsert
export type Exclusion = typeof exclusions.$inferSelect
export type PartyMessage = typeof partyMessages.$inferSelect
