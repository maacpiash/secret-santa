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
// Writes THIRD-PARTY-NOTICES.md: the licence of every package that ships with the app. That's
// what Wrangler bundles into the Worker (found from esbuild's metafile, so a package only a test
// or a tool uses isn't listed) and Trix, which browsers load from public/vendor/trix/, with the
// packages its file bundles (DOMPurify). Run it again whenever a dependency is added, removed or
// upgraded:
//
//   bun run notices
//
// A package with no licence file of its own gets the standard text of its licence from
// scripts/licenses/ (drizzle-orm ships none). Never imported by the Worker.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const output = join(root, 'THIRD-PARTY-NOTICES.md')

/** The fields of a package.json this reads. */
type PackageJson = {
	name: string
	version: string
	license: string
	repository?: string | { url?: string }
	homepage?: string
	author?: string | { name?: string }
}

type Package = {
	name: string
	version: string
	licence: string
	url: string
	text: string
	/** True when the text is the licence's standard one, from scripts/licenses/. */
	standardText: boolean
	author?: string
	notice?: string
}

/** The package folders Wrangler bundles into the Worker. */
function bundledPackageDirs(): string[] {
	const out = mkdtempSync(join(tmpdir(), 'notices-'))
	try {
		const metafile = join(out, 'meta.json')
		execFileSync(
			join(root, 'node_modules/.bin/wrangler'),
			['deploy', '--dry-run', '--outdir', out, '--metafile', metafile],
			{ cwd: root, stdio: 'ignore' }
		)
		const meta = JSON.parse(readFileSync(metafile, 'utf8')) as { inputs: Record<string, unknown> }
		const inputs = Object.keys(meta.inputs)
		const dirs = new Set<string>()
		for (const input of inputs) {
			// The last node_modules/ in the path: a nested copy (better-auth's own zod) is its own package.
			const at = input.lastIndexOf('node_modules/')
			if (at < 0) continue
			const parts = input.slice(at + 'node_modules/'.length).split('/')
			const name = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]
			dirs.add(join(root, input.slice(0, at), 'node_modules', name))
		}
		return [...dirs]
	} finally {
		rmSync(out, { recursive: true, force: true })
	}
}

function readPackage(dir: string): Package {
	const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageJson
	const files = readdirSync(dir)
	const find = (pattern: RegExp) => files.find((file) => pattern.test(file))
	const licenceFile = find(/^(licen[cs]e|copying)(\.(md|txt))?$/i)
	const standard = join(root, 'scripts/licenses', `${pkg.license}.txt`)
	const text = licenceFile
		? readFileSync(join(dir, licenceFile), 'utf8')
		: existsSync(standard)
			? readFileSync(standard, 'utf8')
			: undefined
	if (text === undefined) {
		throw new Error(`${pkg.name} has no licence file, and scripts/licenses/ has no ${pkg.license}.txt`)
	}
	const noticeFile = find(/^notice(\.(md|txt))?$/i)
	const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
	const url = (repository ?? pkg.homepage ?? `https://www.npmjs.com/package/${pkg.name}`)
		.replace(/^git\+/, '')
		.replace(/^git:\/\//, 'https://')
		.replace(/\.git$/, '')
		// npm's shorthand for a GitHub repository: "owner/name".
		.replace(/^(?:github:)?([\w.-]+\/[\w.-]+)$/, 'https://github.com/$1')
	return {
		name: pkg.name,
		version: pkg.version,
		licence: pkg.license,
		url,
		text: text.trim(),
		standardText: !licenceFile,
		author: typeof pkg.author === 'string' ? pkg.author : pkg.author?.name,
		notice: noticeFile && readFileSync(join(dir, noticeFile), 'utf8').trim(),
	}
}

/**
 * Trix, and the dependencies its browser file bundles (DOMPurify), resolved as Node would from
 * Trix's folder. Throws if the vendored file bundles a different version from the one installed.
 */
function browserPackageDirs(): string[] {
	const trix = join(root, 'node_modules/trix')
	const bundle = readFileSync(join(root, 'public/vendor/trix/trix.umd.min.js'), 'utf8').toLowerCase()
	const { dependencies = {} } = JSON.parse(readFileSync(join(trix, 'package.json'), 'utf8')) as {
		dependencies?: Record<string, string>
	}
	const dirs = Object.keys(dependencies).map((name) => {
		const nested = join(trix, 'node_modules', name)
		const dir = existsSync(nested) ? nested : join(root, 'node_modules', name)
		const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as PackageJson
		if (!bundle.includes(`@license ${name} ${version}`)) {
			throw new Error(`public/vendor/trix/ doesn't bundle ${name} ${version}: run \`bun run vendor:trix\``)
		}
		return dir
	})
	return [trix, ...dirs]
}

const packages = [...bundledPackageDirs(), ...browserPackageDirs()]
	.map(readPackage)
	.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version, undefined, { numeric: true }))

// Two versions of one package (zod) with the same licence text are listed once.
const entries: { name: string; versions: string[]; pkg: Package }[] = []
for (const pkg of packages) {
	const same = entries.find((e) => e.name === pkg.name && e.pkg.text === pkg.text && e.pkg.notice === pkg.notice)
	if (same) {
		if (!same.versions.includes(pkg.version)) same.versions.push(pkg.version)
	} else entries.push({ name: pkg.name, versions: [pkg.version], pkg })
}

const fence = '````'
const lines = [
	'# Third-party notices',
	'',
	'Secret Santa is licensed under the GNU Affero General Public License, version 3 or later ([LICENSE](LICENSE)). It ships with the open-source packages below: the ones bundled into the Worker, and Trix, which browsers load from `public/vendor/trix/`, with the DOMPurify its file bundles. Each is used under its own licence, reproduced in full.',
	'',
	'Packages used only to build, test or develop the app (TypeScript, Vitest, Playwright, Wrangler and the like) are not part of what runs, and are not listed.',
	'',
	'This file is generated by `bun run notices` (`scripts/third-party-notices.ts`): run it again after changing dependencies, rather than editing it by hand.',
	'',
	'| Package | Version | Licence |',
	'|---|---|---|',
	...entries.map((e) => `| [${e.name}](${e.pkg.url}) | ${e.versions.join(', ')} | ${e.pkg.licence} |`),
]
for (const { name, versions, pkg } of entries) {
	lines.push(
		'',
		`## ${name} ${versions.join(', ')}`,
		'',
		`${pkg.licence}, from <${pkg.url}>.` +
			(pkg.standardText
				? ` The package ships no licence file, so this is the licence's standard text; copyright ${pkg.author ?? 'its authors'}.`
				: ''),
		'',
		`${fence}text`,
		pkg.text,
		fence
	)
	if (pkg.notice) lines.push('', 'NOTICE:', '', `${fence}text`, pkg.notice, fence)
}
writeFileSync(output, `${lines.join('\n')}\n`)
console.log(`Wrote THIRD-PARTY-NOTICES.md: ${entries.length} packages`)
