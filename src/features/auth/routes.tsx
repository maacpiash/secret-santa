import { Hono } from 'hono'
import { GOOGLE_EMAIL_HAS_ACCOUNT, normalizeEmail } from '../../infrastructure/auth/create-auth'
import type { AppEnv } from '../../presentation/app-env'
import { bindCodeToBrowser, clearCodeBinding, getCodeBinding, getJoinContext } from '../../presentation/cookies'
import { formString, forwardCookies, looksLikeEmail, safeNext } from '../../presentation/http'
import { currentActor, requireUser } from '../../presentation/middleware'
import { findGoogleAccount } from './google-account'
import { startLogin } from './start-login'
import { AccountPage, CheckEmailPage, CodePage, ContinuePage, LinkExpiredPage, LoginPage } from './views'

const GOOGLE_ERROR =
  "That Google account isn't linked to an account here, and can't sign up without an invite. " +
  'If you already have an account with a different email, log in with that email, then link Google from "Your account".'

// Shown on the account page after `?google=…` (ours) or `?error=…` (ours, or Better Auth's OAuth error codes).
const ACCOUNT_NOTICES: Record<string, string> = {
  linked: 'Google is linked. You can log in with either your email or Google.',
  unlinked: 'Google is unlinked. You can still log in with your email.',
}
const ACCOUNT_ERRORS: Record<string, string> = {
  account_already_linked_to_different_user:
    'That Google account already logs in to a different account here. Log in with Google, unlink it on that ' +
    'account\'s page, then log back in here and link it again.',
  [GOOGLE_EMAIL_HAS_ACCOUNT]:
    "That Google account's address already has its own account here, so it can't be linked to this one. " +
    'To log in with that Google account, use the other account.',
  not_fresh: 'For safety, unlinking needs a recent login. Log out, log back in, then try again.',
  unlink_failed: "Google couldn't be unlinked. Please try again.",
}
const LINK_FAILED = "Google wasn't linked. Please try again."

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

// ─── Your account: ways to log in ─────────────────────────────────────────────

authRoutes.get('/account', requireUser, async (c) => {
  const user = c.var.user!
  const google = await findGoogleAccount(c.var.db, currentActor(c).id)
  const error = c.req.query('error')
  return c.html(
    <AccountPage
      name={user.name}
      email={user.email}
      google={google}
      notice={ACCOUNT_NOTICES[c.req.query('google') ?? '']}
      error={error ? (ACCOUNT_ERRORS[error] ?? LINK_FAILED) : undefined}
    />,
  )
})

// Links a Google account (any address) to the logged-in user. Better Auth checks on the way back
// that the same session is still live, and refuses a Google account that belongs to someone else.
authRoutes.post('/account/google', requireUser, async (c) => {
  const res = await c.var.auth.api
    .linkSocialAccount({
      body: { provider: 'google', callbackURL: '/account?google=linked', errorCallbackURL: '/account' },
      headers: c.req.raw.headers,
      asResponse: true,
    })
    .catch(() => null)
  if (!res?.ok) return c.redirect('/account?error=link_failed', 303)
  const { url } = await res.json<{ url: string }>()
  forwardCookies(res, c) // OAuth state cookie
  return c.redirect(url, 303)
})

authRoutes.post('/account/google/unlink', requireUser, async (c) => {
  const google = await findGoogleAccount(c.var.db, currentActor(c).id)
  if (!google) return c.redirect('/account', 303)
  const res = await c.var.auth.api
    .unlinkAccount({ body: { accountId: google.rowId }, headers: c.req.raw.headers, asResponse: true })
    .catch(() => null)
  if (res?.ok) return c.redirect('/account?google=unlinked', 303)
  // Better Auth wants a session from the last day for this (`freshAge`).
  const code = res ? ((await res.json<{ code?: string }>().catch(() => null))?.code ?? '') : ''
  return c.redirect(`/account?error=${code === 'SESSION_NOT_FRESH' ? 'not_fresh' : 'unlink_failed'}`, 303)
})

authRoutes.post('/logout', async (c) => {
  const next = safeNext((await c.req.parseBody()).next, '')
  const res = await c.var.auth.api.signOut({ headers: c.req.raw.headers, asResponse: true })
  forwardCookies(res, c)
  // `next`: e.g. an invite opened while logged in as someone else; log in again, then go back to it.
  return c.redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login', 303)
})
