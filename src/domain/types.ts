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
// Domain types shared by routes, services and the DB schema.

declare const brand: unique symbol

/** Nominal ("branded") type: a string that can't be mixed up with other IDs at compile time. */
export type Brand<T, B extends string> = T & { readonly [brand]: B }

export type UserId = Brand<string, 'UserId'> // issued by Better Auth; cast once where the session is read
export type PartyId = Brand<string, 'PartyId'>
export type InviteId = Brand<string, 'InviteId'>

/** A calendar date with no time zone, e.g. '2026-12-20'. */
export type IsoDate = Brand<string, 'IsoDate'>

export const newPartyId = () => crypto.randomUUID() as PartyId
export const newInviteId = () => crypto.randomUUID() as InviteId

/** Platform-wide role, stored on Better Auth's `user.role`. Exactly one 'admin' (the platform owner). */
export const PLATFORM_ROLES = ['admin', 'organiser', 'user'] as const
export type PlatformRole = (typeof PLATFORM_ROLES)[number]

export const canCreateParties = (role: PlatformRole) => role === 'admin' || role === 'organiser'

/** The platform owner: invites organisers and sees every party (never a pairing). */
export const isPlatformOwner = (role: PlatformRole) => role === 'admin'

/** open → locked → drawn. Unlocking (locked → open) is allowed until the draw. */
export const PARTY_STATUSES = ['open', 'locked', 'drawn'] as const
export type PartyStatus = (typeof PARTY_STATUSES)[number]

/**
 * The fewest people a draw can have. With 2, each knows who drew them; 3 is the smallest party
 * where it stays a secret. Shared: the draw enforces it, the party page explains it.
 */
export const MIN_DRAW_PARTICIPANTS = 3

/** Role within one party. A party can have several owners (co-hosts). */
export const MEMBER_ROLES = ['owner', 'guest'] as const
export type MemberRole = (typeof MEMBER_ROLES)[number]

export const MEMBER_STATUSES = ['pending', 'approved', 'removed'] as const
export type MemberStatus = (typeof MEMBER_STATUSES)[number]

/** How someone came to be in the party. */
export const MEMBER_SOURCES = ['creator', 'invite', 'link'] as const
export type MemberSource = (typeof MEMBER_SOURCES)[number]

/**
 * How someone arrived before signing up: a party's share link, or an email invite.
 * Holds the raw token from the URL; only its hash is ever stored or looked up.
 */
export type JoinContext = { kind: 'link' | 'invite'; token: string }

/** 'party' invites add a member (guest or co-host); 'organiser' invites grant the organiser role. */
export const INVITE_KINDS = ['party', 'organiser'] as const
export type InviteKind = (typeof INVITE_KINDS)[number]

/**
 * Messages a party's hosts can write in their own words (domain/party-messages.ts): the invite
 * email, the email that says names are drawn, and a note on the page that shows who you're buying for.
 */
export const PARTY_MESSAGE_KINDS = ['invite_email', 'draw_email', 'reveal_page'] as const
export type PartyMessageKind = (typeof PARTY_MESSAGE_KINDS)[number]

/** The logged-in user, as use cases see them. Built from the session at the HTTP boundary. */
export type Actor = { id: UserId; role: PlatformRole }

export const isPlatformRole = (value: unknown): value is PlatformRole => PLATFORM_ROLES.includes(value as PlatformRole)

/** What use cases return: expected failures are values, not exceptions. */
export type Result<T, E extends string> = { ok: true; value: T } | { ok: false; error: E }
