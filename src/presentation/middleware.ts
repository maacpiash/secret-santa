import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { isPlatformRole, type Actor, type PlatformRole, type UserId } from '../domain/types'
import { createAuth, type SignUpPolicy } from '../infrastructure/auth/create-auth'
import { getDb, type Db } from '../infrastructure/data/client'
import type { Mailer } from '../infrastructure/email'
import type { AppEnv } from './app-env'

/** Supplied by the composition root (src/index.ts), so this layer never imports features. */
export type ServiceFactories = {
  mailer: (env: CloudflareBindings) => Mailer
  signUpPolicy: (env: CloudflareBindings, db: Db) => SignUpPolicy
}

/** Builds per-request services (env only exists inside a request) and loads the session. */
export const services = (factories: ServiceFactories) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const db = getDb(c.env.DB)
    const mailer = factories.mailer(c.env)
    const auth = createAuth(c.env, {
      ctx: c.executionCtx,
      mailer,
      canSignUp: factories.signUpPolicy(c.env, db),
    })
    c.set('db', db)
    c.set('auth', auth)
    c.set('mailer', sendAfterResponse(mailer, c.executionCtx))

    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    c.set('user', session?.user ?? null)
    await next()
  })

/** Wraps a mailer so `send` returns at once and the email goes out after the response. */
function sendAfterResponse(mailer: Mailer, ctx: Pick<ExecutionContext, 'waitUntil'>): Mailer {
  return {
    async send(email) {
      ctx.waitUntil(mailer.send(email).catch((err) => console.error('Email failed', email.subject, err)))
    },
  }
}

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
  await next()
})

export const requirePlatformRole = (...roles: PlatformRole[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.var.user
    if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
    if (!roles.includes(currentActor(c).role)) return c.text('Not found', 404) // don't reveal admin pages exist
    await next()
  })

/**
 * The logged-in user as use cases see them. Call only behind `requireUser`.
 * The one place the session's id is branded and its role narrowed: an unexpected role counts as 'user'.
 */
export function currentActor(c: Context<AppEnv>): Actor {
  const user = c.var.user
  if (!user) throw new Error('currentActor() called without a logged-in user; add requireUser to the route')
  return { id: user.id as UserId, role: isPlatformRole(user.role) ? user.role : 'user' }
}
