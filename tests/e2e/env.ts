// What the end-to-end tests share: where the app runs, where a run's files go, the test accounts'
// fixed values. Imports nothing else from here, so any module (and the global setup) can use it.
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PORT = 8788
export const BASE_URL = `http://localhost:${PORT}`

export const ROOT = fileURLToPath(new URL('../..', import.meta.url))
/** Everything a run writes: the database, the env file, the server log, saved logins. Wiped each run. */
export const E2E_DIR = join(ROOT, '.wrangler/e2e')
/** What `wrangler dev` prints, emails included (the console mailer): inbox.ts reads it. */
export const SERVER_LOG = join(E2E_DIR, 'wrangler.log')

export const PLATFORM_OWNER_EMAIL = 'owner@example.test'
export const TURNSTILE_SECRET = 'e2e-turnstile-secret'

/**
 * What the login form's (stubbed) widget puts in `cf-turnstile-response`: each browser gets a
 * stand-in for Turnstile's script (people.ts) that makes one of these per widget, with the widget's action.
 */
export const turnstileToken = (action: string, nonce: string) => `e2e-solved:${action}:${nonce}`
