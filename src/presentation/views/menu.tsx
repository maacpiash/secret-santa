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
import type { Child } from 'hono/jsx'

/**
 * A button that opens a small menu of links and buttons (forms), with the Popover API: no script,
 * so it works under the strict CSP, and it closes on Esc or a click elsewhere. It opens under its
 * button, right-aligned, where the browser has CSS anchor positioning, and in the middle of the
 * screen where it doesn't. Without the Popover API the items show inline instead, as they did
 * before there were menus (see .menu in public/styles.css).
 *
 * `id`: unique on the page. `label`: the button's text; `title` names it for screen readers when
 * the text alone doesn't ("⋯"). Items: `<a>`s, and `<form>`s holding one submit `<button>`.
 */
export function Menu(props: { id: string; label: Child; title?: string; children: Child }) {
	return (
		<span class="menu">
			<button
				type="button"
				class="menu-button"
				popovertarget={props.id}
				aria-label={props.title}
				title={props.title}
			>
				{props.label}
			</button>
			<div id={props.id} popover="auto" class="menu-list">
				{props.children}
			</div>
		</span>
	)
}
