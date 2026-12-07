import type { Context } from 'hono'

/** Only same-site paths: blocks open redirects like `//evil.com` or `https://evil.com`. */
export function safeNext(next: unknown, fallback = '/'): string {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback
  return next
}

/** Copies Set-Cookie headers from a Better Auth response (session cookie, OAuth state) onto ours. */
export function forwardCookies(from: Response, c: Context) {
  for (const cookie of from.headers.getSetCookie()) c.header('set-cookie', cookie, { append: true })
}

export const formString = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export const looksLikeEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
