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
// One email box for everyone: existing accounts get a magic link; new accounts get a code,
// but only if they're allowed to sign up. Ineligible addresses see the same "enter your code"
// screen and simply never receive one, so the form can't be used to probe who's allowed in.
import { eq } from 'drizzle-orm'
import type { JoinContext } from '../../domain/types'
import { normalizeEmail, type Auth } from '../../infrastructure/auth/create-auth'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { isEligibleToSignUp } from './sign-up-eligibility'

export type StartLoginDeps = { db: Db; auth: Auth; platformOwnerEmail: string; headers: Headers }
export type StartLoginResult = { method: 'magic-link' | 'code'; email: string }

export async function startLogin(
	{ db, auth, platformOwnerEmail, headers }: StartLoginDeps,
	/** `next` must already be a safe same-site path (safeNext); magic links return there. */
	input: { email: string; join: JoinContext | null; next: string }
): Promise<StartLoginResult> {
	const email = normalizeEmail(input.email)

	const existing = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).get()
	if (existing) {
		await auth.api.signInMagicLink({ body: { email, callbackURL: input.next }, headers })
		return { method: 'magic-link', email }
	}

	const eligible = email === normalizeEmail(platformOwnerEmail) || (await isEligibleToSignUp(db, email, input.join))
	if (eligible) await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } })
	return { method: 'code', email }
}
