import type { Auth } from '../infrastructure/auth/create-auth'
import type { Db } from '../infrastructure/data/client'
import type { Mailer } from '../infrastructure/email'

export type SessionUser = Auth['$Infer']['Session']['user']

/** Hono's type parameter for every app and route in this project. */
export type AppEnv = {
  Bindings: CloudflareBindings
  Variables: {
    db: Db
    auth: Auth
    /** Sends after the response (waitUntil), so a slow provider never slows a page. */
    mailer: Mailer
    /** null when not logged in. Set for every request by the `services` middleware. */
    user: SessionUser | null
  }
}
