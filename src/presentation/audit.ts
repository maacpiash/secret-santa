// Audit events from routes: who did it (the logged-in user's id) is added for you.
import type { Context } from 'hono'
import { sha256Hex } from '../infrastructure/security/tokens'
import { logEvent, type AuditEvent, type AuditFields } from '../infrastructure/log'
import type { AppEnv } from './app-env'

/** Logs `event` with the current user's id (null when logged out). */
export function audit(c: Context<AppEnv>, event: AuditEvent, fields: AuditFields = {}): void {
  logEvent(event, { userId: c.var.user?.id ?? null, ...fields })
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
