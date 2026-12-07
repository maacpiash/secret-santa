// Composition root: the only place that wires features into the app.
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { secureHeaders } from 'hono/secure-headers'
import { authRoutes } from './features/auth/routes'
import { signUpPolicy } from './features/auth/sign-up-policy'
import { consoleMailer } from './infrastructure/email'
import type { AppEnv } from './presentation/app-env'
import { requireUser, services } from './presentation/middleware'
import { Layout } from './presentation/views/layout'

const app = new Hono<AppEnv>()

app.use(secureHeaders())
app.use(csrf()) // form POSTs must come from our own origin
app.use(
  services({
    mailer: () => consoleMailer, // TODO: real provider in production
    signUpPolicy,
  }),
)

// Better Auth's own endpoints (Google callback, session, sign-out, …). Disabled paths return 404.
app.on(['GET', 'POST'], '/api/auth/*', (c) => c.var.auth.handler(c.req.raw))

app.route('/', authRoutes)

// Placeholder home until the parties feature exists.
app.get('/', requireUser, (c) =>
  c.html(
    <Layout>
      <h1>Hi {c.var.user!.name} 👋</h1>
      <form method="post" action="/logout">
        <button type="submit">Log out</button>
      </form>
    </Layout>,
  ),
)

export default app
