// Request limits, backed by Cloudflare's rate limiting bindings (`ratelimits` in wrangler.jsonc).
// Cloudflare counts per location and roughly, so these stop floods (an inbox bombed with login
// emails, a burnt sending quota), not every extra request. The exact defence against guessing a
// code is Better Auth's 3 tries per code.
import type { Context, MiddlewareHandler } from 'hono'
import type { AppEnv } from './app-env'
import { auditRefusal } from './audit'
import { MessagePage } from './views/message-page'

type Limiter = 'AUTH_IP_LIMITER' | 'LOGIN_EMAIL_LIMITER' | 'INVITE_LIMITER'

/** The caller's IP as Cloudflare saw it. Unlike X-Forwarded-For, a client can't set it. */
export const clientIp = (c: Context<AppEnv>) => c.req.header('cf-connecting-ip') ?? 'unknown'

/** True while `key` is within the limiter's budget. Fails closed: if the limiter errors, it's over. */
export async function underLimit(c: Context<AppEnv>, limiter: Limiter, key: string): Promise<boolean> {
  let allowed = false
  try {
    allowed = (await c.env[limiter].limit({ key })).success
  } catch (err) {
    console.error('Rate limiter failed', limiter, err)
  }
  // Not the key: for LOGIN_EMAIL_LIMITER it's an email address.
  if (!allowed) auditRefusal(c, 'rate_limit.hit', { limiter, path: c.req.path })
  return allowed
}

export function tooManyRequests(c: Context<AppEnv>, message: string, backTo?: string) {
  c.header('Retry-After', '60')
  return c.html(<MessagePage title="Slow down" message={message} backTo={backTo} />, 429)
}

/** For every login form (email, code, magic link's Continue, Google): POSTs per IP. */
export const limitLoginsByIp: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method === 'POST' && !(await underLimit(c, 'AUTH_IP_LIMITER', clientIp(c)))) {
    return tooManyRequests(c, 'Too many login attempts from here. Wait a minute, then try again.', '/login')
  }
  await next()
}

/**
 * For sending and resending invites (party and organiser invites share one budget): POSTs per
 * account. Goes after requireUser. `backTo`: the page to offer when refused.
 */
export const limitInviteSendsFrom =
  (backTo: (c: Context<AppEnv>) => string): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    if (c.req.method === 'POST' && !(await underLimit(c, 'INVITE_LIMITER', c.var.user!.id))) {
      return tooManyRequests(c, "You've sent a lot of invites in the last minute. Wait a minute, then try again.", backTo(c))
    }
    await next()
  }

/** Party invites: back to the party's invites page. */
export const limitInviteSends = limitInviteSendsFrom((c) => `/parties/${c.req.param('id')}/invites`)
