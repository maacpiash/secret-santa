/*
 * Secret Santa: a web app for running Secret Santa gift swaps, with private draws.
 * Copyright (C) 2026  Mohammad Abdul Ahad Chowdhury
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */
// Copies the Trix editor (the rich-text box hosts write party messages in) from node_modules into
// public/vendor/trix/, where it's served from this site: the editor page's CSP allows scripts only
// from here, by nonce, and nothing loads from a CDN. `bun install` runs it (postinstall), so the
// copy, which git ignores, always matches the version package.json pins; vendor-trix.test.ts
// checks. To copy it again by hand:
//
//   bun run vendor:trix
//
// Never imported by the Worker.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'node_modules/trix')
const to = join(root, 'public/vendor/trix')

mkdirSync(to, { recursive: true })
// The UMD build defines window.Trix for public/js/message-editor.js. Its header keeps the copyright line.
copyFileSync(join(from, 'dist/trix.umd.min.js'), join(to, 'trix.umd.min.js'))
copyFileSync(join(from, 'LICENSE'), join(to, 'LICENSE'))
const { version } = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')) as { version: string }
console.log(`Copied Trix ${version} to public/vendor/trix/`)
