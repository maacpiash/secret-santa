// Security headers for every response: Hono's secureHeaders defaults (HSTS, nosniff,
// Referrer-Policy: no-referrer, X-Frame-Options, ...) plus a strict Content-Security-Policy.
// The app has no JavaScript and no inline styles, so the policy allows no scripts at all and
// styles only from this site (public/styles.css).
import { secureHeaders } from 'hono/secure-headers'

export const securityHeaders = secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'none'"],
    scriptSrc: ["'none'"],
    styleSrc: ["'self'"],
    // Browsers also check form-action on the redirect that follows a POST. "Log in with Google"
    // and "Link Google" POST to us and we redirect to Google's consent page.
    formAction: ["'self'", 'https://accounts.google.com'],
    baseUri: ["'none'"],
    frameAncestors: ["'none'"],
  },
})
