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
// The Google account linked to a user, if any, for the account page.
import { and, eq } from 'drizzle-orm'
import type { UserId } from '../../domain/types'
import { account } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'

export type LinkedGoogleAccount = {
	/** Better Auth's row id: what `unlinkAccount` takes. */
	rowId: string
	/** The Google address, for display; null if Google didn't give one. */
	email: string | null
}

export async function findGoogleAccount(db: Db, userId: UserId): Promise<LinkedGoogleAccount | null> {
	const row = await db
		.select({ id: account.id, idToken: account.idToken })
		.from(account)
		.where(and(eq(account.userId, userId), eq(account.providerId, 'google')))
		.get()
	return row ? { rowId: row.id, email: emailFromIdToken(row.idToken) } : null
}

/**
 * Reads `email` from the ID token Better Auth stored at sign-in or link time. Not verified here:
 * Better Auth verified it when Google sent it, and it's only shown to the account's own user.
 */
export function emailFromIdToken(idToken: string | null): string | null {
	const payload = idToken?.split('.')[1]
	if (!payload) return null
	try {
		const bytes = Uint8Array.from(atob(payload.replaceAll('-', '+').replaceAll('_', '/')), (ch) => ch.charCodeAt(0))
		const claims: unknown = JSON.parse(new TextDecoder().decode(bytes))
		const email = typeof claims === 'object' && claims !== null && 'email' in claims ? claims.email : null
		return typeof email === 'string' ? email : null
	} catch {
		return null
	}
}
