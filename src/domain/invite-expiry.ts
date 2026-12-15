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
// How long an invite link works (party and organiser invites), and how its expiry reads in emails and pages.

export const INVITE_TTL_DAYS = 14

export const inviteExpiresAt = (now: Date) => new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000)

export const isExpired = (expiresAt: Date, now: Date) => expiresAt.getTime() <= now.getTime()

/** e.g. "Tue 22 December 2026". Sydney time: the parties are Australian (AUD budgets). */
export const formatExpiry = (expiresAt: Date) =>
	new Intl.DateTimeFormat('en-AU', {
		weekday: 'short',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'Australia/Sydney',
	}).format(expiresAt)
