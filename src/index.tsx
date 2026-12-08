// Composition root: the only place that wires features into the app.
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { secureHeaders } from 'hono/secure-headers'
import { authRoutes } from './features/auth/routes'
import { signUpPolicy } from './features/auth/sign-up-policy'
import { inviteRoutes } from './features/invites/routes'
import { membershipRoutes } from './features/membership/routes'
import { partyRoutes } from './features/parties/routes'
import { createMailer } from './infrastructure/email'
import type { AppEnv } from './presentation/app-env'
import { services } from './presentation/middleware'

const app = new Hono<AppEnv>()

app.use(secureHeaders())
app.use(csrf()) // form POSTs must come from our own origin
app.use(
  services({
    mailer: createMailer, // Cloudflare Email Sending; the console locally (EMAIL_TRANSPORT)
    signUpPolicy,
  }),
)

// Better Auth's own endpoints (Google callback, session, sign-out, …). Disabled paths return 404.
app.on(['GET', 'POST'], '/api/auth/*', (c) => c.var.auth.handler(c.req.raw))

app.route('/', authRoutes)
app.route('/', partyRoutes)
app.route('/', membershipRoutes)
app.route('/', inviteRoutes)

export default app
