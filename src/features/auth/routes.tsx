import { Hono } from 'hono'
import { normalizeEmail } from '../../infrastructure/auth/create-auth'
import type { AppEnv } from '../../presentation/app-env'
import { bindCodeToBrowser, clearCodeBinding, getCodeBinding, getJoinContext } from '../../presentation/cookies'
import { formString, forwardCookies, looksLikeEmail, safeNext } from '../../presentation/http'
import { startLogin } from './start-login'
import { CheckEmailPage, CodePage, ContinuePage, LinkExpiredPage, LoginPage } from './views'

const GOOGLE_ERROR = "That Google account can't sign up here. Open your invite or party link first, then try again."

export const authRoutes = new Hono<AppEnv>()

authRoutes.get('/login', (c) => {
  const next = safeNext(c.req.query('next'))
  if (c.var.user) return c.redirect(next)
  return c.html(<LoginPage next={next} error={c.req.query('error') ? GOOGLE_ERROR : undefined} />)
})

// Step 1: email → magic link (existing account) or code (new account, if allowed).
authRoutes.post('/login', async (c) => {
  const form = await c.req.parseBody()
  const next = safeNext(form.next)
  const email = formString(form.email)
  if (!looksLikeEmail(email)) return c.html(<LoginPage next={next} email={email} error="Enter a valid email address." />, 400)

  const result = await startLogin(
    { db: c.var.db, auth: c.var.auth, platformOwnerEmail: c.env.PLATFORM_OWNER_EMAIL, headers: c.req.raw.headers },
    { email, join: await getJoinContext(c), next },
  )
  if (result.method === 'magic-link') return c.html(<CheckEmailPage email={result.email} />)

  await bindCodeToBrowser(c, result.email)
  return c.html(<CodePage email={result.email} next={next} />)
})

// Step 2 (new accounts): code + name, only from the browser that asked for the code.
authRoutes.post('/login/verify', async (c) => {
  const form = await c.req.parseBody()
  const next = safeNext(form.next)
  const email = normalizeEmail(formString(form.email))
  const otp = formString(form.otp)
  const name = formString(form.name).slice(0, 60)

  if ((await getCodeBinding(c)) !== email) {
    return c.html(<LoginPage next={next} email={email} error="Please start again in this browser to get a new code." />, 400)
  }
  if (!/^\d{6}$/.test(otp) || !name) {
    return c.html(<CodePage email={email} next={next} error="Enter the 6-digit code and your name." />, 400)
  }

  const res = await c.var.auth.api
    .signInEmailOTP({ body: { email, otp, name }, headers: c.req.raw.headers, asResponse: true })
    .catch(() => null)
  if (!res?.ok) {
    return c.html(<CodePage email={email} next={next} error="That code didn't work. Check it, or start again for a new one." />, 400)
  }

  clearCodeBinding(c)
  forwardCookies(res, c)
  return c.redirect(next, 303)
})

// Magic link landing page: GET only shows a button, so scanners opening the link don't use it up.
authRoutes.get('/auth/continue', (c) => {
  const token = c.req.query('token')
  return token ? c.html(<ContinuePage token={token} next={safeNext(c.req.query('next'))} />) : c.redirect('/login')
})

authRoutes.post('/auth/continue', async (c) => {
  const form = await c.req.parseBody()
  const token = formString(form.token)
  const res = token
    ? await c.var.auth.api.magicLinkVerify({ query: { token }, headers: c.req.raw.headers, asResponse: true }).catch(() => null)
    : null
  const signedIn = res?.headers.getSetCookie().some((cookie) => cookie.includes('session_token='))
  if (!res || !signedIn) return c.html(<LinkExpiredPage />, 400)

  forwardCookies(res, c)
  return c.redirect(safeNext(form.next), 303)
})

authRoutes.post('/auth/google', async (c) => {
  const next = safeNext((await c.req.parseBody()).next)
  const res = await c.var.auth.api.signInSocial({
    body: { provider: 'google', callbackURL: next, errorCallbackURL: '/login?error=google' },
    headers: c.req.raw.headers,
    asResponse: true,
  })
  const { url } = await res.json<{ url: string }>()
  forwardCookies(res, c) // OAuth state cookie
  return c.redirect(url, 303)
})

authRoutes.post('/logout', async (c) => {
  const next = safeNext((await c.req.parseBody()).next, '')
  const res = await c.var.auth.api.signOut({ headers: c.req.raw.headers, asResponse: true })
  forwardCookies(res, c)
  // `next`: e.g. an invite opened while logged in as someone else; log in again, then go back to it.
  return c.redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login', 303)
})
