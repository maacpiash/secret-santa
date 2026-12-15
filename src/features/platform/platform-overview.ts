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
// The platform owner's overview of every party: its status, its hosts (names and addresses, so
// they can be reached) and how many people are in it. Never who drew whom, and never exclusions:
// this file doesn't read either table, so nothing on the page can give a pairing away.
import { and, desc, eq, ne, sql, type SQL } from 'drizzle-orm'
import {
	isPlatformOwner,
	type Actor,
	type IsoDate,
	type PartyId,
	type PartyStatus,
	type Result,
} from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type PartySummary = {
	id: PartyId
	name: string
	status: PartyStatus
	swapDate: IsoDate | null
	createdAt: Date
	hosts: { name: string; email: string }[]
	/** Approved members, hosts included. */
	members: number
	/** Asked to join through the share link, waiting for a host. */
	pending: number
	/** Approved members taking part in the draw. */
	inDraw: number
	/** The platform owner is in this party, so its page opens for them. */
	viewerIsMember: boolean
}

export type PlatformOverview = { parties: PartySummary[]; organisers: number }

export async function platformOverview(
	{ db }: { db: Db },
	actor: Actor
): Promise<Result<PlatformOverview, 'forbidden'>> {
	if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

	const count = (condition: SQL) => sql<number>`coalesce(sum(case when ${condition} then 1 else 0 end), 0)`
	const [rows, counts, hosts, mine, organisers] = await Promise.all([
		db
			.select({
				id: parties.id,
				name: parties.name,
				status: parties.status,
				swapDate: parties.swapDate,
				createdAt: parties.createdAt,
			})
			.from(parties)
			.orderBy(desc(parties.createdAt))
			.all(),
		db
			.select({
				partyId: partyMembers.partyId,
				members: count(sql`${partyMembers.status} = 'approved'`),
				pending: count(sql`${partyMembers.status} = 'pending'`),
				inDraw: count(sql`${partyMembers.status} = 'approved' and ${partyMembers.participates} = 1`),
			})
			.from(partyMembers)
			.groupBy(partyMembers.partyId)
			.all(),
		db
			.select({ partyId: partyMembers.partyId, name: user.name, email: user.email })
			.from(partyMembers)
			.innerJoin(user, eq(user.id, partyMembers.userId))
			.where(and(eq(partyMembers.role, 'owner'), eq(partyMembers.status, 'approved')))
			.orderBy(user.name)
			.all(),
		db
			.select({ partyId: partyMembers.partyId })
			.from(partyMembers)
			.where(and(eq(partyMembers.userId, actor.id), ne(partyMembers.status, 'removed')))
			.all(),
		db
			.select({ n: sql<number>`count(*)` })
			.from(user)
			.where(eq(user.role, 'organiser'))
			.get(),
	])

	const countsOf = new Map(counts.map((c) => [c.partyId, c]))
	const hostsOf = new Map<PartyId, { name: string; email: string }[]>()
	for (const h of hosts) hostsOf.set(h.partyId, [...(hostsOf.get(h.partyId) ?? []), { name: h.name, email: h.email }])
	const myParties = new Set(mine.map((m) => m.partyId))

	return {
		ok: true,
		value: {
			organisers: organisers?.n ?? 0,
			parties: rows.map((p) => {
				const c = countsOf.get(p.id)
				return {
					...p,
					hosts: hostsOf.get(p.id) ?? [],
					members: Number(c?.members ?? 0),
					pending: Number(c?.pending ?? 0),
					inDraw: Number(c?.inDraw ?? 0),
					viewerIsMember: myParties.has(p.id),
				}
			}),
		},
	}
}
