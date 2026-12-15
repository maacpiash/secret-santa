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
// Audit events from routes: who did it (the logged-in user's id) is added for you.
import type { Context } from 'hono'
import { sha256Hex } from '../infrastructure/security/tokens'
import { logEvent, type AuditEvent, type AuditFields } from '../infrastructure/log'
import type { AppEnv } from './app-env'

/** Logs `event` with the current user's id (null when logged out). */
export function audit(c: Context<AppEnv>, event: AuditEvent, fields: AuditFields = {}): void {
	logEvent(event, { userId: c.var.user?.id ?? null, ...fields })
}

/**
 * After someone drops out of a drawn party (application/drop-out.ts): logs what happened to the
 * draw. Never who took over or for whom: that would put a pairing in the logs.
 */
export function auditDropOut(
	c: Context<AppEnv>,
	dropOut: { kind: 'none' | 'takeover' | 'repair' | 'cancel' | 'detach'; partyId: string; reason?: string }
): void {
	if (dropOut.kind === 'takeover') audit(c, 'draw.santa_took_over', { partyId: dropOut.partyId })
	if (dropOut.kind === 'repair') audit(c, 'draw.loop_repaired', { partyId: dropOut.partyId })
	if (dropOut.kind === 'cancel') audit(c, 'draw.cancelled', { partyId: dropOut.partyId, reason: dropOut.reason })
}

/** For refusals: also the caller's IP, to trace abuse. */
export function auditRefusal(c: Context<AppEnv>, event: AuditEvent, fields: AuditFields = {}): void {
	audit(c, event, { ip: c.req.header('cf-connecting-ip') ?? null, ...fields })
}

/**
 * Stands in for an email address in logs: the same address always gives the same hash (the one
 * login_email_requests stores), so attempts on one address can be followed without logging it.
 */
export const addressHash = (email: string) => sha256Hex(email.trim().toLowerCase())
