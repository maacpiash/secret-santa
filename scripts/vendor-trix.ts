// Copies the Trix editor (the rich-text box hosts write party messages in) from node_modules into
// public/vendor/trix/, where it's served from this site: the editor page's CSP allows scripts only
// from here, by nonce, and nothing loads from a CDN. `bun install` runs it (postinstall), so the
// copy, which git ignores, always matches the version package.json pins; vendor-trix.test.ts
// checks. To copy it again by hand:
//
//   bun run vendor:trix
//
// Never imported by the Worker.
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'node_modules/trix')
const to = join(root, 'public/vendor/trix')

mkdirSync(to, { recursive: true })
// The UMD build defines window.Trix for public/js/message-editor.js. Its header keeps the copyright line.
copyFileSync(join(from, 'dist/trix.umd.min.js'), join(to, 'trix.umd.min.js'))
copyFileSync(join(from, 'LICENSE'), join(to, 'LICENSE'))
console.log(
	`Copied Trix ${(await import(join(from, 'package.json'), { with: { type: 'json' } })).default.version} to public/vendor/trix/`
)
