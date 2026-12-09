import type { Child } from 'hono/jsx'

export function Layout({ title, children }: { title?: string; children: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{title ? `${title} · Secret Santa` : 'Secret Santa'}</title>
        {/* A static asset (public/), not an inline <style>: the CSP only allows styles from this site. */}
        <link rel="stylesheet" href="/styles.css" />
      </head>
      <body>
        <main>{children}</main>
      </body>
    </html>
  )
}
