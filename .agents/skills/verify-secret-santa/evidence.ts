// Proof for a verification journey, written where cleanup never looks:
// .wrangler/verify/evidence/<run>/<browser>/<journey>/. Each capture is numbered, so the folder
// reads in the order things happened: steps.log says what was done and where it landed.
import { execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { type Page, test } from '@playwright/test'
import { E2E_DIR, ROOT } from '../../../tests/e2e/env'
import { allEmails } from '../../../tests/e2e/inbox'

export const EVIDENCE_ROOT = join(ROOT, '.wrangler/verify/evidence')

const counts = new Map<string, number>()

/** This journey's evidence folder, made on first use with a copy of the journey: what was run. */
export function evidenceDir(): string {
	const info = test.info()
	const journey = basename(info.file).replace(/\.spec\.ts$/, '')
	const dir = join(EVIDENCE_ROOT, process.env.VERIFY_RUN ?? 'unnamed', info.project.name, journey)
	if (!existsSync(dir)) {
		mkdirSync(dir, { recursive: true })
		// As .txt: `bun lint` reads every .ts under .wrangler/, and evidence must never fail it.
		copyFileSync(info.file, join(dir, `${basename(info.file)}.txt`))
	}
	return dir
}

const slug = (text: string) =>
	text
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, '-')
		.replaceAll(/^-|-$/g, '')

/**
 * Records `action` (what the person just did) and the state it led to: a full-page screenshot,
 * the page's ARIA snapshot (what a screen reader gets: roles, names, text) and its address.
 */
export async function capture(page: Page, step: string, action: string): Promise<void> {
	const dir = evidenceDir()
	const n = (counts.get(dir) ?? 0) + 1
	counts.set(dir, n)
	const name = `${String(n).padStart(2, '0')}-${slug(step)}`
	// caret: 'initial', since hiding the caret sets an inline style on every editable element. Trix
	// then re-reads its HTML with that style in it, and the editor's CSP blocks it.
	await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true, caret: 'initial' })
	writeFileSync(join(dir, `${name}.aria.yml`), `${await page.locator('body').ariaSnapshot()}\n`)
	appendFileSync(join(dir, 'steps.log'), `${name}\n  did:  ${action}\n  at:   ${page.url()}\n`)
}

/** Adds every email sent to these addresses so far (the console mailer's, from the server log) to emails.txt. */
export function saveEmails(...addresses: string[]): void {
	const emails = allEmails().filter(e => addresses.includes(e.to))
	const text = emails.map(e => `To: ${e.to}\nSubject: ${e.subject}\n\n${e.text.trim()}\n`).join('\n---\n\n')
	appendFileSync(join(evidenceDir(), 'emails.txt'), `=== ${addresses.join(', ')}\n\n${text || '(no emails)\n'}\n`)
}

/**
 * Runs one read-only query on this run's local D1 and saves it with its rows. SELECT only, and
 * never on `assignments`: who drew whom is proven through each person's own reveal page.
 */
export function selectRows(label: string, sql: string): Record<string, unknown>[] {
	if (!/^\s*select\b/i.test(sql) || /\bassignments\b/i.test(sql)) {
		throw new Error(`selectRows runs one SELECT, never on assignments: ${sql}`)
	}
	const out = execFileSync(
		join(ROOT, 'node_modules/.bin/wrangler'),
		['d1', 'execute', 'santa', '--local', '--persist-to', join(E2E_DIR, 'state'), '--json', '--command', sql],
		{ cwd: ROOT, encoding: 'utf8', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }
	)
	const rows = (JSON.parse(out) as { results: Record<string, unknown>[] }[])[0]?.results ?? []
	appendFileSync(join(evidenceDir(), 'db.txt'), `${label}\n${sql}\n${JSON.stringify(rows, null, 2)}\n\n`)
	return rows
}
