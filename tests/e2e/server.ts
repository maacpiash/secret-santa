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
// Playwright's global setup: before any spec, starts the app with `wrangler dev` on its own port,
// with its own local D1 (fresh each run) and fixed test values instead of a developer's .env, plus
// a fake Turnstile siteverify for the login form, then makes the accounts the specs use
// (accounts.ts). A developer's own `bun run dev` (port 8787, .wrangler/state) is never touched.
// It runs once per `bun run test:e2e`, and once per `--ui` window. See docs/testing.md.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { createWriteStream, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { createAccounts } from './accounts'
import { BASE_URL, E2E_DIR, PLATFORM_OWNER_EMAIL, PORT, ROOT, SERVER_LOG, TURNSTILE_SECRET } from './env'

export default async function globalSetup() {
	// Before wiping anything: it may be another run's (a `--ui` window still open, say).
	if (await answers(BASE_URL)) {
		throw new Error(`Something is already running on port ${PORT}. Stop it, then run the end-to-end tests again.`)
	}
	rmSync(E2E_DIR, { recursive: true, force: true })
	mkdirSync(E2E_DIR, { recursive: true })

	const siteverify = await startFakeSiteverify()
	const envFile = join(E2E_DIR, 'e2e.env')
	writeFileSync(
		envFile,
		Object.entries({
			BETTER_AUTH_URL: BASE_URL,
			BETTER_AUTH_SECRET: 'e2e-better-auth-secret-at-least-32-chars',
			COOKIE_SECRET: 'e2e-cookie-secret',
			GOOGLE_CLIENT_ID: 'e2e-google-client-id',
			GOOGLE_CLIENT_SECRET: 'e2e-google-client-secret',
			PLATFORM_OWNER_EMAIL,
			EMAIL_TRANSPORT: 'console', // never send real email
			TURNSTILE_SECRET,
			TURNSTILE_SITEVERIFY_URL: siteverify.url,
		})
			.map(([k, v]) => `${k}=${v}\n`)
			.join('')
	)

	const state = join(E2E_DIR, 'state')
	const migrated = spawnSync(wranglerBin, ['d1', 'migrations', 'apply', 'santa', '--local', '--persist-to', state], {
		cwd: ROOT,
		env: wranglerEnv(),
		encoding: 'utf8',
	})
	if (migrated.status !== 0)
		throw new Error(`Migrating the test database failed:\n${migrated.stdout}${migrated.stderr}`)

	const wrangler = spawn(
		wranglerBin,
		[
			'dev',
			'--port',
			String(PORT),
			'--persist-to',
			state,
			'--env-file',
			envFile,
			'--show-interactive-dev-session=false',
		],
		{ cwd: ROOT, env: wranglerEnv(), stdio: ['ignore', 'pipe', 'pipe'] }
	)
	const log = createWriteStream(SERVER_LOG)
	wrangler.stdout.pipe(log)
	wrangler.stderr.pipe(log)
	const stop = async () => {
		wrangler.kill()
		await new Promise<void>((done) => siteverify.server.close(() => done()))
	}
	try {
		await waitUntilReady(wrangler)
		await createAccounts()
	} catch (error) {
		await stop()
		throw error
	}
	return stop
}

const wranglerBin = join(ROOT, 'node_modules/.bin/wrangler')

/** Our env, minus anything that would override the env file (Wrangler also reads secrets from it). */
function wranglerEnv() {
	const env: Record<string, string | undefined> = { ...process.env, WRANGLER_SEND_METRICS: 'false' }
	for (const name of [
		'BETTER_AUTH_URL',
		'BETTER_AUTH_SECRET',
		'COOKIE_SECRET',
		'GOOGLE_CLIENT_ID',
		'GOOGLE_CLIENT_SECRET',
		'PLATFORM_OWNER_EMAIL',
		'EMAIL_TRANSPORT',
		'TURNSTILE_SECRET',
		'TURNSTILE_SITEVERIFY_URL',
	]) {
		delete env[name]
	}
	return env
}

async function answers(url: string) {
	try {
		await fetch(url, { signal: AbortSignal.timeout(1000) })
		return true
	} catch {
		return false
	}
}

async function waitUntilReady(wrangler: ChildProcess) {
	let exited = false
	wrangler.once('exit', () => (exited = true))
	const deadline = Date.now() + 60_000
	while (Date.now() < deadline) {
		if (exited) throw new Error(`wrangler dev stopped before it was ready: see ${SERVER_LOG}`)
		if (await answers(`${BASE_URL}/login`)) return
		await new Promise((r) => setTimeout(r, 250))
	}
	throw new Error(`wrangler dev wasn't ready after a minute: see ${SERVER_LOG}`)
}

/**
 * Answers as Cloudflare's siteverify would for a token our stub widget made: solved on localhost,
 * for the widget's action, and only once. Anything else is refused, as Cloudflare would.
 */
async function startFakeSiteverify(): Promise<{ server: Server; url: string }> {
	const used = new Set<string>()
	const answer = async (req: IncomingMessage, res: ServerResponse) => {
		let body = ''
		for await (const chunk of req) body += chunk
		const form = new URLSearchParams(body)
		const token = form.get('response') ?? ''
		const match = /^e2e-solved:([a-z]+):[\w-]+$/.exec(token)
		const ok = req.method === 'POST' && form.get('secret') === TURNSTILE_SECRET && match && !used.has(token)
		if (ok) used.add(token)
		res.setHeader('content-type', 'application/json')
		res.end(
			JSON.stringify(
				ok
					? { success: true, hostname: 'localhost', action: match[1], 'error-codes': [] }
					: {
							success: false,
							'error-codes': [used.has(token) ? 'timeout-or-duplicate' : 'invalid-input-response'],
						}
			)
		)
	}
	// Node ignores the promise a handler returns, so a failure answers 500 instead of going unhandled.
	const server = createServer((req, res) => {
		answer(req, res).catch((err: unknown) => {
			res.statusCode = 500
			res.end(String(err))
		})
	})
	// 127.0.0.1, not localhost: workerd may try ::1 first. Any free port.
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
	const { port } = server.address() as { port: number }
	return { server, url: `http://127.0.0.1:${port}/siteverify` }
}
