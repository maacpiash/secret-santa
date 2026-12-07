import { createMiddleware } from 'hono/factory'
import type { PlatformRole } from '../domain/types'
import { createAuth, type SignUpPolicy } from '../infrastructure/auth/create-auth'
import { getDb, type Db } from '../infrastructure/data/client'
import type { Mailer } from '../infrastructure/email/mailer'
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
    const auth = createAuth(c.env, {
      ctx: c.executionCtx,
      mailer: factories.mailer(c.env),
      canSignUp: factories.signUpPolicy(c.env, db),
    })
    c.set('db', db)
    c.set('auth', auth)

    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    c.set('user', session?.user ?? null)
    await next()
  })

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
  await next()
})

export const requirePlatformRole = (...roles: PlatformRole[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.var.user
    if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
    if (!roles.includes(user.role as PlatformRole)) return c.text('Not found', 404) // don't reveal admin pages exist
    await next()
  })
