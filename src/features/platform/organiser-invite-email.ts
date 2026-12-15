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
// The organiser invite email, shared by inviting and resending. The raw token only ever goes into
// this link. It comes from the app's own sender: it's about the platform, not a party.
import { formatExpiry } from '../../domain/invite-expiry'
import { emails, type Email } from '../../infrastructure/email'

export function organiserInviteEmail(
	to: string,
	p: { baseUrl: string; token: string; inviterName: string; expiresAt: Date }
): Email {
	return emails.organiserInvite(to, {
		inviterName: p.inviterName,
		url: new URL(`/o/${p.token}`, p.baseUrl).toString(),
		expires: formatExpiry(p.expiresAt),
	})
}
