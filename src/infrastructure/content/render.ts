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
// A cleaned party message (sanitise.ts), with its placeholders filled in: as HTML for an email or
// a page, and as plain text for the email's text part. Values are text, escaped like any other:
// a party called "<b>Hi</b>" shows those characters, and a value is never read for placeholders.
// A placeholder without a value (unknown, or not given for this message) comes out empty.
import { isPlaceholderName, placeholderToken, type PlaceholderValues } from '../../domain/party-messages'
import { escapeHtml } from './escape-html'
import { writeHtml, type MessageNode, type WriteOptions } from './sanitise'

type Fill = (name: string) => string
const fillFrom =
	(values: PlaceholderValues): Fill =>
	(name) =>
		(isPlaceholderName(name) ? values[name] : undefined) ?? ''

/** Links open in a new tab, and tell the site nothing about where they came from. */
const LINK_ATTRS = ' rel="noopener noreferrer nofollow" target="_blank"'

/** Email clients ignore <style>, so emails get inline styles, in step with the frame in infrastructure/email. */
const EMAIL_STYLES: WriteOptions['attrs'] = (node, depth) => {
	if (node.tag === 'a') return ` style="color:#b3261e"${LINK_ATTRS}`
	const top = depth === 0 ? 'margin:0 0 16px;' : 'margin:0;'
	if (node.tag === 'p') return ` style="${top}"`
	if (node.tag === 'h2')
		return ` style="${depth === 0 ? 'margin:0 0 12px;' : 'margin:0;'}font-size:18px;line-height:1.3"`
	if (node.tag === 'ul' || node.tag === 'ol') return ` style="${top}padding-left:24px"`
	return ''
}
const PAGE_ATTRS: WriteOptions['attrs'] = (node) => (node.tag === 'a' ? LINK_ATTRS : '')

/**
 * HTML for an email (inline styles) or a page (public/styles.css styles it, under `.host-message`).
 * Safe to put in a page or an email as it is.
 */
export function renderMessageHtml(
	nodes: readonly MessageNode[],
	values: PlaceholderValues,
	target: 'email' | 'page'
): string {
	const fill = fillFrom(values)
	return writeHtml(nodes, {
		placeholder: (name) => escapeHtml(fill(name)),
		attrs: target === 'email' ? EMAIL_STYLES : PAGE_ATTRS,
	})
}

/**
 * Plain text: a blank line between paragraphs, "## " before a heading, "- " or "1. " before list
 * items, and a link's address after its text.
 */
export const renderMessageText = (nodes: readonly MessageNode[], values: PlaceholderValues): string =>
	plainText(nodes, { fill: fillFrom(values), heading: '## ' })

/**
 * The same plain text with placeholders left as `{{name}}`, and headings as plain lines: what the
 * editor shows without JavaScript, where saving keeps only words and line breaks.
 */
export const messageTextWithTokens = (nodes: readonly MessageNode[]): string =>
	plainText(nodes, { fill: placeholderToken, heading: '' })

/** `heading`: what goes before a heading's text. */
type TextOptions = { fill: Fill; heading: string }

function plainText(nodes: readonly MessageNode[], options: TextOptions): string {
	return textOf(nodes, options)
		.replaceAll('\u00a0', ' ')
		.split('\n')
		.map((line) => line.trimEnd())
		.join('\n')
		.replaceAll(/\n{3,}/g, '\n\n')
		.trim()
}

/** Blocks come wrapped in blank lines; plainText tidies them up. */
function textOf(nodes: readonly MessageNode[], options: TextOptions): string {
	const { fill } = options
	let out = ''
	for (const node of nodes) {
		if (node.type === 'text') out += node.text
		else if (node.type === 'placeholder') out += fill(node.name)
		else if (node.tag === 'br') out += '\n'
		else if (node.tag === 'strong' || node.tag === 'em') out += textOf(node.children, options)
		else if (node.tag === 'a') {
			const label = textOf(node.children, options)
			out += label.trim() === node.href ? label : `${label} (${node.href})`
		} else if (node.tag === 'ul' || node.tag === 'ol') {
			let n = 0
			const items = node.children.map((child) => {
				if (child.type !== 'element' || child.tag !== 'li') return textOf([child], options).trim()
				const marker = node.tag === 'ol' ? `${++n}. ` : '- '
				// An item's later lines (and any list inside it) line up under its first.
				const body = textOf(child.children, options)
					.trim()
					.replaceAll(/\n+/g, `\n${' '.repeat(marker.length)}`)
				return `${marker}${body}`
			})
			out += `\n\n${items.filter(Boolean).join('\n')}\n\n`
		} else if (node.tag === 'h2') {
			// On one line, so the mark is before all of it.
			out += `\n\n${options.heading}${textOf(node.children, options)
				.trim()
				.replaceAll(/\s*\n\s*/g, ' ')}\n\n`
		} else {
			// p, li outside a list
			out += `\n\n${textOf(node.children, options).trim()}\n\n`
		}
	}
	return out
}
