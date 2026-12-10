// Cloudflare Turnstile's server-side check. The widget on the login form puts a single-use token
// in the `cf-turnstile-response` field; only siteverify can say whether it's real.
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const TURNSTILE_FIELD = 'cf-turnstile-response'

export type TurnstileCheck = {
  secret: string
  token: string
  /** The visitor's IP (cf-connecting-ip), if known. */
  remoteIp: string | undefined
  /** The hostname the widget must have been solved on: this deployment's own. */
  hostname: string
  /** The widget's `data-action`, so a token from another form can't be reused here. */
  action: string
}

/**
 * True only if Cloudflare confirms the token was solved on `hostname` for `action`.
 * Fails closed: a missing token, a refusal, an error or a timeout are all false.
 */
export async function verifyTurnstile({ secret, token, remoteIp, hostname, action }: TurnstileCheck): Promise<boolean> {
  if (!token || token.length > 2048) return false
  try {
    const body = new URLSearchParams({ secret, response: token })
    if (remoteIp) body.set('remoteip', remoteIp)
    const res = await fetch(SITEVERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`siteverify answered ${res.status}`)
    const result = await res.json<{ success?: unknown; hostname?: unknown; action?: unknown; 'error-codes'?: unknown }>()
    if (result.success === true && result.hostname === hostname && result.action === action) return true
    // Never log the token itself.
    console.warn('Turnstile refused', { errors: result['error-codes'], hostname: result.hostname, action: result.action })
    return false
  } catch (err) {
    console.error('Turnstile siteverify failed', err)
    return false
  }
}
