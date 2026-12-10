// Security headers: the Content-Security-Policy, and (at the bottom) Hono's defaults plus a
// Permissions-Policy. The app has no JavaScript of its own and no inline styles, so every
// page allows no scripts at all and styles only from this site (public/styles.css). The one
// exception is a page showing the Turnstile widget (the login form): it sets turnstileCsp itself,
// which allows Turnstile's script by a nonce fresh for that response, and Turnstile's iframe.
import type { MiddlewareHandler } from 'hono'
import { secureHeaders } from 'hono/secure-headers'

type Directives = Record<string, string[]>

const STRICT: Directives = {
  'default-src': ["'none'"],
  'script-src': ["'none'"],
  'style-src': ["'self'"],
  // Browsers also check form-action on the redirect that follows a POST. "Log in with Google"
  // and "Link Google" POST to us and we redirect to Google's consent page.
  'form-action': ["'self'", 'https://accounts.google.com'],
  'base-uri': ["'none'"],
  'frame-ancestors': ["'none'"],
}

const serialize = (directives: Directives) =>
  Object.entries(directives)
    .map(([name, values]) => [name, ...values].join(' '))
    .join('; ')

export const STRICT_CSP = serialize(STRICT)

/** For a page with the Turnstile widget: its script (by nonce, plus what that script loads) and its iframe. */
export const turnstileCsp = (nonce: string) =>
  serialize({
    ...STRICT,
    'script-src': [`'nonce-${nonce}'`, "'strict-dynamic'"],
    'frame-src': ['https://challenges.cloudflare.com'],
  })

/** A fresh, unguessable nonce for one response. */
export function newNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
}

/** Sets the strict policy on every response that hasn't set its own. */
export const contentSecurityPolicy: MiddlewareHandler = async (c, next) => {
  await next()
  if (!c.res.headers.has('Content-Security-Policy')) c.res.headers.set('Content-Security-Policy', STRICT_CSP)
}

/**
 * Hono's defaults (HSTS, nosniff, Referrer-Policy: no-referrer, X-Frame-Options, ...) plus a
 * Permissions-Policy that switches off powerful features the app never uses, for this page and
 * anything it embeds (Turnstile's iframe). Passkey (publickey-credentials-*) and Turnstile's
 * private-state-token features are left alone.
 */
export const baseSecurityHeaders = secureHeaders({
  permissionsPolicy: {
    accelerometer: [],
    ambientLightSensor: [],
    autoplay: [],
    battery: [],
    bluetooth: [],
    browsingTopics: [],
    camera: [],
    displayCapture: [],
    geolocation: [],
    gyroscope: [],
    hid: [],
    idleDetection: [],
    magnetometer: [],
    microphone: [],
    midi: [],
    payment: [],
    screenWakeLock: [],
    serial: [],
    usb: [],
    xrSpatialTracking: [],
  },
})
