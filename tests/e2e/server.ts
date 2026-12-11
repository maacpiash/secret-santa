// Playwright's global setup: before any spec, starts the app with `wrangler dev` on its own port,
// with its own local D1 (fresh each run) and fixed test values instead of a developer's .env, plus
// a fake Turnstile siteverify for the login form. A developer's own `bun run dev` (port 8787,
// .wrangler/state) is never touched. See docs/testing.md.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { createWriteStream, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PORT = 8788
export const BASE_URL = `http://localhost:${PORT}`

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
/** Everything a run writes: the database, the env file, the server log, saved logins. Wiped each run. */
export const E2E_DIR = join(ROOT, '.wrangler/e2e')
/** What `wrangler dev` prints, emails included (the console mailer): inbox.ts reads it. */
export const SERVER_LOG = join(E2E_DIR, 'wrangler.log')

export const PLATFORM_OWNER_EMAIL = 'owner@example.test'
const TURNSTILE_SECRET = 'e2e-turnstile-secret'

/**
 * What the login form's (stubbed) widget puts in `cf-turnstile-response`: fixtures.ts serves a
 * stand-in for Turnstile's script that makes one of these per widget, with the widget's action.
 */
export const turnstileToken = (action: string, nonce: string) => `e2e-solved:${action}:${nonce}`

export default async function globalSetup() {
	rmSync(E2E_DIR, { recursive: true, force: true })
	mkdirSync(E2E_DIR, { recursive: true })
	if (await answers(BASE_URL)) {
		throw new Error(`Something is already running on port ${PORT}. Stop it, then run the end-to-end tests again.`)
	}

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
	wrangler.stdout!.pipe(log)
	wrangler.stderr!.pipe(log)
	await waitUntilReady(wrangler)

	return async () => {
		wrangler.kill()
		await new Promise<void>((done) => siteverify.server.close(() => done()))
	}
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
	wrangler.kill()
	throw new Error(`wrangler dev wasn't ready after a minute: see ${SERVER_LOG}`)
}

/**
 * Answers as Cloudflare's siteverify would for a token our stub widget made: solved on localhost,
 * for the widget's action, and only once. Anything else is refused, as Cloudflare would.
 */
async function startFakeSiteverify(): Promise<{ server: Server; url: string }> {
	const used = new Set<string>()
	const server = createServer(async (req, res) => {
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
	})
	// 127.0.0.1, not localhost: workerd may try ::1 first. Any free port.
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
	const { port } = server.address() as { port: number }
	return { server, url: `http://127.0.0.1:${port}/siteverify` }
}
