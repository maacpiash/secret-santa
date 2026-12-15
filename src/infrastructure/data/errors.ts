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
/**
 * True when a database error carries `code`: a trigger's RAISE message (e.g. 'last_owner') or
 * constraint text. Drizzle wraps D1's error, so this walks the `cause` chain.
 */
export function hasDbErrorCode(err: unknown, code: string): boolean {
	for (let e: unknown = err; e instanceof Error; e = e.cause) if (e.message.includes(code)) return true
	return false
}
