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
  textarea, select { font: inherit; padding: .6rem .75rem; border-radius: .5rem; border: 1px solid #8886; }
  input, button { font: inherit; padding: .6rem .75rem; border-radius: .5rem; border: 1px solid #8886; }
  button { cursor: pointer; font-weight: 500; }
  button.primary { background: #b3261e; color: white; border-color: transparent; }
  .error { color: #b3261e; }
  .muted { opacity: .75; font-size: .9rem; }
  .divider { text-align: center; opacity: .6; margin: .5rem 0; }
  h2 { font-size: 1.15rem; margin: 1.5rem 0 .5rem; }
  a.button { display: inline-block; text-decoration: none; color: inherit; font-weight: 500;
    padding: .6rem .75rem; border-radius: .5rem; border: 1px solid #8886; }
  a.button.primary { background: #b3261e; color: white; border-color: transparent; }
  ul.cards { list-style: none; padding: 0; display: grid; gap: .5rem; }
  ul.cards a { display: grid; padding: .75rem; border: 1px solid #8886; border-radius: .5rem;
    text-decoration: none; color: inherit; }
  ul.people { list-style: none; padding: 0; display: grid; gap: .5rem; }
  ul.people li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .5rem; }
  .actions { display: flex; flex-wrap: wrap; gap: .25rem; }
  form.inline { display: inline; margin: 0; }
  form.inline button { padding: .3rem .6rem; font-size: .85rem; }
  button.link { background: none; border: none; padding: 0; color: LinkText; text-decoration: underline; font: inherit; cursor: pointer; }
  dialog[popover] { max-width: min(24rem, calc(100vw - 2rem)); padding: 1.25rem; border-radius: .75rem; border: 1px solid #8886; }
  dialog[popover] h2 { margin-top: 0; }
  dialog[popover] > button { width: 100%; }
  dialog[popover]::backdrop { background: #0006; }
  /* Popover where supported; otherwise the link to the confirmation page. No JS either way. */
  .with-popover { display: none; }
  @supports selector(:popover-open) {
    .with-popover { display: inline; }
    .without-popover { display: none; }
  }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: .25rem 1rem; }
  dt { font-weight: 500; }
  dd { margin: 0; }
  .email-name { display: flex; align-items: center; gap: .25rem; font-weight: 400; }
  .email-name input { flex: 1; min-width: 0; }
  input.share-link { width: 100%; box-sizing: border-box; font-family: ui-monospace, monospace; font-size: .85rem; }
`
