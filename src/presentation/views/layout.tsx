import type { Child } from 'hono/jsx'

export function Layout({ title, children }: { title?: string; children: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{title ? `${title} · Secret Santa` : 'Secret Santa'}</title>
        <style>{css}</style>
      </head>
      <body>
        <main>{children}</main>
      </body>
    </html>
  )
}

const css = `
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; line-height: 1.5; }
  body { margin: 0; padding: 2rem 1rem; }
  main { max-width: 26rem; margin: 0 auto; }
  h1 { font-size: 1.5rem; margin: 0 0 1rem; }
  form { display: grid; gap: .75rem; margin: 1rem 0; }
  label { display: grid; gap: .25rem; font-weight: 500; }
  input, button { font: inherit; padding: .6rem .75rem; border-radius: .5rem; border: 1px solid #8886; }
  button { cursor: pointer; font-weight: 500; }
  button.primary { background: #b3261e; color: white; border-color: transparent; }
  .error { color: #b3261e; }
  .muted { opacity: .75; font-size: .9rem; }
  .divider { text-align: center; opacity: .6; margin: .5rem 0; }
`
