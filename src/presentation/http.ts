import type { Context } from 'hono'

const SAME_SITE = new URL('https://same-site.invalid')

/**
 * Only same-site paths: blocks open redirects like `//evil.com`, `https://evil.com` and `/\tevil.com`.
 * Parses `next` the way a browser will (which drops tabs and newlines and reads `\` as `/`), keeps it
 * only if it stays on this site, and returns the parsed path, so what we redirect to is what we checked.
 */
export function safeNext(next: unknown, fallback = '/'): string {
  if (typeof next !== 'string' || !next.startsWith('/')) return fallback
  try {
    const url = new URL(next, SAME_SITE)
    return url.origin === SAME_SITE.origin ? url.pathname + url.search + url.hash : fallback
  } catch {
    return fallback
  }
}

/** Copies Set-Cookie headers from a Better Auth response (session cookie, OAuth state) onto ours. */
export function forwardCookies(from: Response, c: Context) {
  for (const cookie of from.headers.getSetCookie()) c.header('set-cookie', cookie, { append: true })
}

export const formString = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export const looksLikeEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
