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
// Cleans the HTML of a party message (domain/party-messages.ts) that a host sent from the Trix
// editor, or that's coming back out of the database. Nothing a browser sends is trusted: the
// result is rebuilt from scratch, holding only paragraphs, one level of heading (<h2>), line
// breaks, bold, italics, https links and lists, text, and placeholders. Other people read it (in emails and on the reveal
// page), so this is what stops a host putting a script, a tracking image, a form or a style in
// front of them.
//
// HTMLRewriter (lol-html) only splits the input into start tags, end tags and text, in order. It
// builds no tree and doesn't decode entities, so we decode them, and build our own tree: always
// balanced, whatever the input, because we close every element ourselves when we write it out.
import { escapeHtml } from './escape-html'

/**
 * Paragraphs are stored and sent as <p>; Trix writes them as <div>s (toEditorHtml turns them
 * back). One heading level, <h2>: the page around a message has its own <h1>.
 */
export type MessageTag = 'p' | 'h2' | 'br' | 'strong' | 'em' | 'a' | 'ul' | 'ol' | 'li'

export type MessageNode =
	| { type: 'text'; text: string }
	/** `{{name}}` in text, or a placeholder chip from the editor. Any name: whether it may be used is checked separately. */
	| { type: 'placeholder'; name: string }
	| { type: 'element'; tag: MessageTag; href?: string; children: MessageNode[] }

/** The content type of the editor's placeholder chips (Trix content attachments). */
export const PLACEHOLDER_CONTENT_TYPE = 'application/vnd.santa.placeholder'

const KEPT: Record<string, MessageTag> = {
	p: 'p',
	div: 'p',
	// Any heading, pasted from elsewhere, is our one heading.
	h1: 'h2',
	h2: 'h2',
	h3: 'h2',
	h4: 'h2',
	h5: 'h2',
	h6: 'h2',
	br: 'br',
	strong: 'strong',
	b: 'strong',
	em: 'em',
	i: 'em',
	a: 'a',
	ul: 'ul',
	ol: 'ol',
	li: 'li',
}
const BLOCKS = new Set<MessageTag>(['p', 'h2', 'ul', 'ol', 'li'])
/** Blocks that hold only text (and inline tags): another block starting closes them, as in a browser. */
const TEXT_BLOCKS = new Set<MessageTag>(['p', 'h2'])

/** Dropped with everything in them. Any other tag we don't keep goes, and its content stays. */
const DROPPED = new Set([
  'script', 'style', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'noscript', 'noembed', 'noframes',
  'textarea', 'title', 'head', 'svg', 'math', 'select', 'option', 'xmp', 'plaintext', 'canvas', 'audio', 'video',
  'picture', 'figure', 'button', 'form', 'img', 'input',
]) // prettier-ignore
const VOID = new Set([
	'area',
	'base',
	'br',
	'col',
	'embed',
	'hr',
	'img',
	'input',
	'link',
	'meta',
	'source',
	'track',
	'wbr',
])

const MAX_HREF_LENGTH = 2_000
const PLACEHOLDER_NAME = /^[a-z_]{1,40}$/
const PLACEHOLDER_IN_TEXT = /\{\{([a-z_]{1,40})\}\}/g

// ─── Tokens ─────────────────────────────────────────────────────────────────

/** Each start tag gets an id, and its end tag (if there is one) the same id. */
type Token =
	| { kind: 'start'; id: number; tag: string; attrs: Map<string, string>; hasEnd: boolean }
	| { kind: 'end'; id: number }
	| { kind: 'text'; text: string }

async function tokenize(html: string): Promise<Token[]> {
	const tokens: Token[] = []
	let nextId = 0
	const rewriter = new HTMLRewriter()
		.on('*', {
			element(el) {
				const id = nextId++
				const tag = el.tagName.toLowerCase()
				const start: Token = { kind: 'start', id, tag, attrs: new Map(), hasEnd: false }
				for (const [name, value] of el.attributes) start.attrs.set(name.toLowerCase(), value)
				tokens.push(start)
				if (VOID.has(tag)) return
				try {
					el.onEndTag(() => void tokens.push({ kind: 'end', id }))
					start.hasEnd = true
				} catch {
					// lol-html refuses for an element that can't have an end tag (`<div/>`): nothing to wait for.
				}
			},
		})
		.onDocument({
			text(chunk) {
				if (!chunk.text) return
				const last = tokens.at(-1)
				if (last?.kind === 'text') last.text += chunk.text
				else tokens.push({ kind: 'text', text: chunk.text })
			},
		})
	await rewriter.transform(new Response(html)).arrayBuffer()
	return tokens
}

// ─── Text ───────────────────────────────────────────────────────────────────

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

/**
 * Decodes the entities browsers write when serialising (`&amp;` `&lt;` `&gt;` `&quot;` `&nbsp;`)
 * and numeric ones. Any other named entity stays as written: it then shows as typed, which is safe.
 */
export function decodeEntities(value: string): string {
	return value.replaceAll(
		/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));?/gi,
		(whole, hex?: string, dec?: string, name?: string) => {
			if (name !== undefined)
				return whole.endsWith(';') && Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : whole
			const code = hex !== undefined ? parseInt(hex, 16) : Number(dec)
			return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)
				? '\ufffd'
				: String.fromCodePoint(code)
		}
	)
}

// Bidi embeddings, overrides and isolates (they can make text display as something else), and
// control characters other than whitespace.
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const UNWANTED = /[\u202a-\u202e\u2066-\u2069\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]/g

/** As a browser shows it: runs of whitespace are one space. Non-breaking spaces stay. */
const cleanText = (raw: string) =>
	decodeEntities(raw)
		.normalize('NFC')
		.replace(UNWANTED, '')
		.replaceAll(/[\t\n\f\r ]+/g, ' ')

/** Text, with each `{{name}}` in it split out as a placeholder. */
function textNodes(text: string): MessageNode[] {
	const nodes: MessageNode[] = []
	let at = 0
	for (const m of text.matchAll(PLACEHOLDER_IN_TEXT)) {
		if (m.index > at) nodes.push({ type: 'text', text: text.slice(at, m.index) })
		nodes.push({ type: 'placeholder', name: m[1] })
		at = m.index + m[0].length
	}
	if (at < text.length) nodes.push({ type: 'text', text: text.slice(at) })
	return nodes
}

// ─── Attributes ─────────────────────────────────────────────────────────────

/**
 * Absolute https links only: no javascript:, data:, plain http, or links relative to us. Never
 * one with `{{` in it: placeholders are filled in text only, never in a link.
 */
function safeHref(value: string | undefined): string | null {
	if (value === undefined) return null
	const href = decodeEntities(value).trim()
	if (href.length > MAX_HREF_LENGTH || href.includes('{{')) return null
	let url: URL
	try {
		url = new URL(href)
	} catch {
		return null
	}
	return url.protocol === 'https:' ? url.href : null
}

/** The field of an editor placeholder chip: a figure whose Trix attachment JSON says it's one. */
function placeholderOf(attrs: Map<string, string>): string | null {
	const json = attrs.get('data-trix-attachment')
	if (json === undefined) return null
	try {
		const attachment: unknown = JSON.parse(decodeEntities(json))
		if (typeof attachment !== 'object' || attachment === null) return null
		const { contentType, field } = attachment as Record<string, unknown>
		return contentType === PLACEHOLDER_CONTENT_TYPE && typeof field === 'string' && PLACEHOLDER_NAME.test(field)
			? field
			: null
	} catch {
		return null
	}
}

// ─── The tree ───────────────────────────────────────────────────────────────

type ElementNode = Extract<MessageNode, { type: 'element' }>
/** `id`: its start tag's, to match the end tag; null when it has none. */
type Open = { node: ElementNode; id: number | null }

/**
 * Parses and cleans message HTML. Never fails: whatever it's given, it returns a tree holding
 * only what's allowed. Text outside any paragraph goes into a <p> of its own, and paragraphs and
 * headings never hold another block (one starting closes them, as in a browser).
 */
export async function parseMessageHtml(html: string): Promise<MessageNode[]> {
	const root: MessageNode[] = []
	const stack: Open[] = []
	const children = () => stack.at(-1)?.node.children ?? root
	const inside = (tag: MessageTag) => stack.some(o => o.node.tag === tag)
	const inInline = () => stack.some(o => !BLOCKS.has(o.node.tag))
	// Inline content straight in the root gets a <p>, closed again when a block starts.
	const ensureBlock = () => {
		if (stack.length > 0) return
		const p: Open = { node: { type: 'element', tag: 'p', children: [] }, id: null }
		root.push(p.node)
		stack.push(p)
	}

	let skipUntil: number | null = null // the id of a dropped element we're inside
	for (const token of await tokenize(html)) {
		if (skipUntil !== null) {
			if (token.kind === 'end' && token.id === skipUntil) skipUntil = null
			continue
		}

		if (token.kind === 'text') {
			const text = cleanText(token.text)
			if (!text) continue
			const parent = stack.at(-1)?.node.tag
			if ((parent === undefined || parent === 'ul' || parent === 'ol') && !text.trim()) continue // whitespace between blocks
			ensureBlock()
			children().push(...textNodes(text))
			continue
		}

		if (token.kind === 'end') {
			const at = stack.findLastIndex(o => o.id === token.id)
			if (at !== -1) stack.length = at // closes it, and anything left open inside it
			continue
		}

		if (token.tag === 'figure') {
			const name = placeholderOf(token.attrs)
			if (name) {
				ensureBlock()
				children().push({ type: 'placeholder', name })
			}
			if (token.hasEnd) skipUntil = token.id
			continue
		}
		if (DROPPED.has(token.tag)) {
			if (token.hasEnd) skipUntil = token.id
			continue
		}

		// Only KEPT's own keys: `<constructor>` would otherwise find the object's built-in `constructor`.
		let tag: MessageTag | undefined = Object.hasOwn(KEPT, token.tag) ? KEPT[token.tag] : undefined
		if (tag === undefined) continue // unwrapped: its content stays, in whatever is open
		if (tag === 'li' && stack.at(-1)?.node.tag === 'li') stack.pop() // a new item ends the last one, as in a browser
		if (tag === 'li' && !['ul', 'ol'].includes(stack.at(-1)?.node.tag ?? '')) tag = 'p'

		if (tag === 'br') {
			ensureBlock()
			children().push({ type: 'element', tag: 'br', children: [] })
			continue
		}

		let href: string | undefined
		if (tag === 'a') {
			const safe = safeHref(token.attrs.get('href'))
			if (!safe || inside('a')) continue // a link without a usable address, or inside another: just its text
			href = safe
		}
		if (BLOCKS.has(tag)) {
			if (inInline()) continue // a block inside bold or a link: its content stays inline
			const textBlock = stack.findLastIndex(o => TEXT_BLOCKS.has(o.node.tag))
			if (tag !== 'li' && textBlock !== -1) stack.length = textBlock // closes it
		} else {
			ensureBlock()
		}

		const node: ElementNode =
			href === undefined ? { type: 'element', tag, children: [] } : { type: 'element', tag, href, children: [] }
		children().push(node)
		if (token.hasEnd) stack.push({ node, id: token.id })
		else stack.push({ node, id: null }) // `<div/>`: open until its parent closes (`<br>`, the one void tag kept, is done above)
	}
	return prune(root)
}

/**
 * Drops empty bold, italics, links, paragraphs and headings: they'd be invisible, and only clutter the
 * stored HTML. The text either side then joins up, and is split into placeholders again:
 * `{{guest_<b></b>name}}` is a placeholder once stored, so it must be one now, when it's checked.
 */
function prune(nodes: MessageNode[]): MessageNode[] {
	const kept: MessageNode[] = []
	let text = ''
	const flush = () => {
		// Each piece had its spaces collapsed; where two meet (across a tag that went), they could double.
		if (text) kept.push(...textNodes(text.replaceAll(/ {2,}/g, ' ')))
		text = ''
	}
	for (const node of nodes) {
		if (node.type === 'text') {
			text += node.text
			continue
		}
		if (node.type === 'placeholder') {
			flush()
			kept.push(node)
			continue
		}
		const children = prune(node.children)
		if (children.length === 0 && ['strong', 'em', 'a', 'p', 'h2'].includes(node.tag)) continue
		flush()
		kept.push({ ...node, children })
	}
	flush()
	return kept
}

// ─── Writing it out ─────────────────────────────────────────────────────────

/**
 * How to write the tree out. `placeholder`: stored as `{{name}}`, in the editor as a chip, sent as
 * its value. `attrs`: extra attributes for an element (inline styles for email, a link's `rel`),
 * given how deep it is (0: top level). `tagName`: what to call a tag (the editor's <div>s).
 */
export type WriteOptions = {
	placeholder: (name: string) => string
	attrs?: (node: ElementNode, depth: number) => string
	tagName?: (tag: MessageTag) => string
}

/** The tree as HTML, every element closed, every text and attribute escaped. */
export function writeHtml(nodes: readonly MessageNode[], options: WriteOptions, depth = 0): string {
	let out = ''
	for (const node of nodes) {
		if (node.type === 'text') out += escapeHtml(node.text)
		else if (node.type === 'placeholder') out += options.placeholder(node.name)
		else if (node.tag === 'br') out += '<br>'
		else {
			const tag = options.tagName?.(node.tag) ?? node.tag
			const href = node.href === undefined ? '' : ` href="${escapeHtml(node.href)}"`
			out += `<${tag}${href}${options.attrs?.(node, depth) ?? ''}>${writeHtml(node.children, options, depth + 1)}</${tag}>`
		}
	}
	return out
}

/** What's stored: placeholders as `{{name}}`. Parsing it again gives the same tree. */
export const toStoredHtml = (nodes: readonly MessageNode[]) => writeHtml(nodes, { placeholder: name => `{{${name}}}` })

/**
 * For the editor: paragraphs as Trix's <div>s, and placeholders as Trix content attachments
 * (chips) carrying their name in `field`. `label` names a placeholder for people; one it doesn't
 * know stays as `{{name}}` text.
 */
export function toEditorHtml(nodes: readonly MessageNode[], label: (name: string) => string | null): string {
	return writeHtml(nodes, {
		tagName: tag => (tag === 'p' ? 'div' : tag),
		placeholder: name => {
			const text = label(name)
			if (text === null) return escapeHtml(`{{${name}}}`)
			const attachment = { content: placeholderChip(text), contentType: PLACEHOLDER_CONTENT_TYPE, field: name }
			// Angle brackets escaped inside the JSON, as Trix writes it, so its paste sanitiser keeps it.
			const json = JSON.stringify(attachment).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')
			return `<figure data-trix-attachment="${escapeHtml(json)}" data-trix-content-type="${PLACEHOLDER_CONTENT_TYPE}"></figure>`
		},
	})
}

/** A chip's content in the editor. public/js/message-editor.js builds the same. */
export const placeholderChip = (label: string) => `<span class="placeholder-chip">${escapeHtml(label)}</span>`

/**
 * Without JavaScript the editor is a plain text box: blank lines start a new paragraph, other
 * line breaks stay line breaks. Returns HTML for parseMessageHtml.
 */
export function textToMessageHtml(text: string): string {
	return text
		.replaceAll(/\r\n?/g, '\n')
		.split(/\n[ \t]*\n\s*/)
		.map(paragraph => paragraph.trim())
		.filter(Boolean)
		.map(paragraph => `<p>${paragraph.split('\n').map(escapeHtml).join('<br>')}</p>`)
		.join('')
}

// ─── Reading it ─────────────────────────────────────────────────────────────

/** Every placeholder name in the tree, each once. */
export function placeholderNames(nodes: readonly MessageNode[]): string[] {
	const names = new Set<string>()
	const walk = (list: readonly MessageNode[]) => {
		for (const node of list) {
			if (node.type === 'placeholder') names.add(node.name)
			else if (node.type === 'element') walk(node.children)
		}
	}
	walk(nodes)
	return [...names]
}

/** The text people read, without formatting or placeholders, in characters (code points). */
export function textLength(nodes: readonly MessageNode[]): number {
	let length = 0
	for (const node of nodes) {
		if (node.type === 'text') length += [...node.text].length
		else if (node.type === 'element') length += textLength(node.children)
	}
	return length
}

/** True when there's nothing to read: no words and no placeholders. */
export const isBlank = (nodes: readonly MessageNode[]): boolean =>
	nodes.every(node =>
		node.type === 'text'
			? !node.text.replaceAll('\u00a0', ' ').trim()
			: node.type === 'element'
				? isBlank(node.children)
				: false
	)
