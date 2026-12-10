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
import { contentSecurityPolicy } from './presentation/security-headers'

const app = new Hono<AppEnv>()

app.use(secureHeaders()) // HSTS, nosniff, Referrer-Policy: no-referrer, X-Frame-Options, ...
app.use(contentSecurityPolicy) // no scripts, styles only from public/; the login page allows Turnstile's
app.use(csrf()) // form POSTs must come from our own origin
app.use(
  services({
    mailer: createMailer, // Cloudflare Email Sending; the console locally (EMAIL_TRANSPORT)
    signUpPolicy,
  }),
)

// Of Better Auth's own HTTP endpoints, only Google's callback (for signing in and for linking) is
// reachable. Every other flow runs through our routes, which call auth.api.* on the server, so
// endpoints Better Auth adds or renames in an update can't open a way around them. The rest of
// /api/auth/* falls through to a 404.
app.on(['GET', 'POST'], '/api/auth/callback/google', (c) => c.var.auth.handler(c.req.raw))

app.route('/', authRoutes)
app.route('/', partyRoutes)
app.route('/', membershipRoutes)
app.route('/', inviteRoutes)

export default app
