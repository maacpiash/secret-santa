import type { Auth } from '../infrastructure/auth/create-auth'
import type { Db } from '../infrastructure/data/client'

export type SessionUser = Auth['$Infer']['Session']['user']

/** Hono's type parameter for every app and route in this project. */
export type AppEnv = {
  Bindings: CloudflareBindings
  Variables: {
    db: Db
    auth: Auth
    /** null when not logged in. Set for every request by the `services` middleware. */
    user: SessionUser | null
  }
}
