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
// Unbiased random integers from the platform's CSPRNG, for the draw. Never Math.random.

const RANGE = 2 ** 32

/**
 * A uniformly random integer in [0, maxExclusive), from crypto.getRandomValues. Rejection
 * sampling: values from the top, incomplete stretch of the 32-bit range are drawn again,
 * because taking them modulo `maxExclusive` would favour the smaller results.
 */
export function cryptoRandomInt(maxExclusive: number): number {
	if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > RANGE) {
		throw new RangeError(`maxExclusive must be a whole number from 1 to 2^32, not ${maxExclusive}`)
	}
	const limit = RANGE - (RANGE % maxExclusive) // the largest multiple of maxExclusive that fits
	const buffer = new Uint32Array(1)
	for (;;) {
		crypto.getRandomValues(buffer)
		if (buffer[0] < limit) return buffer[0] % maxExclusive
	}
}
