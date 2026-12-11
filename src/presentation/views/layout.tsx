import { tryGetContext } from 'hono/context-storage'
import type { Child } from 'hono/jsx'
import { isPlatformOwner, isPlatformRole } from '../../domain/types'
import type { AppEnv } from '../app-env'
import { Menu } from './menu'

/** `head`: anything a page adds to <head>, e.g. the editor's scripts. */
export function Layout({ title, head, children }: { title?: string; head?: Child; children: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{title ? `${title} · Secret Santa` : 'Secret Santa'}</title>
        {/* A static asset (public/), not an inline <style>: the CSP only allows styles from this site. */}
        <link rel="stylesheet" href="/styles.css" />
        {head}
      </head>
      <body>
        <SiteHeader />
        <main>{children}</main>
      </body>
    </html>
  )
}

/**
 * On every page someone logged in sees: who they are, and a menu of the pages about their account.
 * It reads the user from the request (contextStorage in src/index.tsx), so pages don't pass it.
 */
function SiteHeader() {
  const user = tryGetContext<AppEnv>()?.var.user
  if (!user) return null
  const platformOwner = isPlatformRole(user.role) && isPlatformOwner(user.role)
  return (
    <header class="site-header">
      <div class="site-header-inner">
        <span class="logged-in-as">
          Logged in as <strong>{user.name}</strong>
        </span>
        <Menu id="account-menu" label="Menu ▾">
          <a href="/account">Your account</a>
          {/* The platform feature's page. */}
          {platformOwner && <a href="/platform">Platform</a>}
          <form method="post" action="/logout">
            <button type="submit">Log out</button>
          </form>
        </Menu>
      </div>
    </header>
  )
}
