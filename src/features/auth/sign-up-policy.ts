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
// Plugged into Better Auth's sign-up hook by the composition root. It reads the join cookie from
// the request creating the account, so the rule also covers Google sign-in, which never goes
// through our own routes.
import type { SignUpPolicy } from '../../infrastructure/auth/create-auth'
import type { Db } from '../../infrastructure/data/client'
import { readJoinContext } from '../../presentation/cookies'
import { invitedAddress, isEligibleToSignUp } from './sign-up-eligibility'

export const signUpPolicy =
	(env: CloudflareBindings, db: Db): SignUpPolicy =>
	async ({ email, headers }) => {
		const join = await readJoinContext(headers, env.BETTER_AUTH_URL, env.COOKIE_SECRET)
		if (await isEligibleToSignUp(db, email, join)) return true
		// A live invite for another address (Google with a different account): logged apart, because
		// the login page then tells them which address the invite is for.
		return (await invitedAddress(db, join)) ? 'not_invited_address' : 'not_invited'
	}
