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
// The party message editor (src/features/parties/message-views.tsx). Swaps the plain text box for
// Trix (public/vendor/trix/, loaded just before this) with our own toolbar. Placeholders go in as
// chips, from the toolbar's Insert field menu or by typing `{{`, which offers the ones this message
// can use. Preview opens in a dialog, without leaving the page. Loaded by nonce on the editor page
// only (editorCsp); without it, the text box and the Preview button still work. Whatever the
// editor sends, the server cleans it again (src/infrastructure/content/sanitise.ts): nothing here
// is a safety check.
(() => {
	"use strict";

	/** @typedef {{ name: string, label: string }} Placeholder One of data-placeholders: what this message can use. */
	/** @typedef {[number, number]} Range Trix's selection: positions in getDocument().toString(). */
	/**
	 * The few calls this makes on Trix's editor (`trixEditor.editor`).
	 * @typedef {object} TrixEditor
	 * @property {() => Range} getSelectedRange
	 * @property {(range: Range | number) => void} setSelectedRange
	 * @property {() => { toString(): string }} getDocument
	 * @property {(attachment: unknown) => void} insertAttachment
	 * @property {(position: number) => DOMRect | undefined} getClientRectAtPosition
	 */
	/** @typedef {HTMLElement & { editor: TrixEditor }} TrixEditorElement */

	// The chips' content type and markup: the same as PLACEHOLDER_CONTENT_TYPE and placeholderChip in sanitise.ts.
	const PLACEHOLDER = "application/vnd.santa.placeholder";
	/** `{{` and what's been typed of a name since, just before the cursor. */
	const TYPING_PLACEHOLDER = /\{\{([a-z_]{0,40})$/i;

	/** @type {HTMLElement | null} */
	const holder = document.querySelector(".message-editor");
	const toolbarTemplate = /** @type {HTMLTemplateElement | null} */ (
		document.getElementById("message-toolbar-template")
	);
	/** @type {any} */
	const Trix = /** @type {any} */ (window).Trix;
	if (!holder || !toolbarTemplate || !Trix) return;

	// Only what the server keeps: without these, pasting a quote, code or strikethrough can't make
	// one, and a pasted heading is ours only if it's an <h2>. Before any editor starts, as Trix reads its config as it goes.
	for (const name of ["heading1", "quote", "code"])
		delete Trix.config.blockAttributes[name];
	delete Trix.config.textAttributes.strike;
	// Our one heading, <h2> (the page has its own <h1>): a line of its own, like Trix's heading1.
	Trix.config.blockAttributes.heading2 = {
		tagName: "h2",
		terminal: true,
		breakOnReturn: true,
		group: false,
	};

	/** @type {Placeholder[]} */
	const placeholders = JSON.parse(holder.dataset.placeholders ?? "[]");
	const labels = new Map(placeholders.map((p) => [p.name, p.label]));

	/** @param {string} value */
	const escapeHtml = (value) =>
		value.replaceAll(
			/[&<>"']/g,
			(ch) =>
				/** @type {Record<string, string>} */ ({
					"&": "&amp;",
					"<": "&lt;",
					">": "&gt;",
					'"': "&quot;",
					"'": "&#39;",
				})[ch],
		);
	/** Our own markup only: never anything pasted or typed. @param {string} label */
	const chipContent = (label) =>
		`<span class="placeholder-chip">${escapeHtml(label)}</span>`;
	/** @param {Placeholder} placeholder */
	const chip = ({ name, label }) =>
		new Trix.Attachment({
			content: chipContent(label),
			contentType: PLACEHOLDER,
			field: name,
		});

	// What the form sends: Trix keeps it up to date. Only here does the field get its name, so a
	// browser without this script sends the text box instead.
	const input = document.createElement("input");
	input.type = "hidden";
	input.id = "body-html";
	input.name = "body_html";
	input.value = holder.dataset.editorHtml ?? "";

	const element = /** @type {TrixEditorElement} */ (
		document.createElement("trix-editor")
	);
	element.setAttribute("input", input.id);
	element.setAttribute("toolbar", "message-toolbar");
	element.setAttribute("aria-labelledby", "body-label");
	element.setAttribute("placeholder", holder.dataset.placeholder ?? "");

	// No files or images, and only chips this message can use: anything else pasted in goes. A
	// chip shows our own label, whatever a pasted one said. (The server checks all this again.)
	element.addEventListener("trix-file-accept", (event) =>
		event.preventDefault(),
	);
	element.addEventListener("trix-attachment-add", (event) => {
		const attachment = /** @type {any} */ (event).attachment;
		const label =
			attachment.getContentType() === PLACEHOLDER
				? labels.get(attachment.getAttribute("field"))
				: undefined;
		if (label === undefined) attachment.remove();
		else attachment.setAttributes({ content: chipContent(label) });
	});

	const suggestions = setUpSuggestions();

	// The label pointed at the text box; it names the editor now.
	document.querySelector('label[for="body-text"]')?.removeAttribute("for");
	holder.replaceChildren(
		toolbarTemplate.content.cloneNode(true),
		element,
		input,
		suggestions,
	);
	setUpFieldMenu();
	setUpPreview();

	/**
	 * Preview, in a modal dialog over the editor: the form as it is (saved or not) goes to the
	 * preview route, and what comes back (the preview, or what's wrong with the draft) fills the
	 * dialog. If that fails (signed out, say), the form goes as it would without this script.
	 */
	function setUpPreview() {
		const dialog = document.getElementById("preview-dialog");
		const form = /** @type {HTMLElement} */ (holder).closest("form");
		if (
			!(dialog instanceof HTMLDialogElement) ||
			!form ||
			typeof dialog.showModal !== "function"
		)
			return;
		const body = /** @type {HTMLElement} */ (
			dialog.querySelector(".preview-dialog-body")
		);
		const url = dialog.dataset.previewUrl ?? "";
		/** The preview being fetched, to drop when another is asked for or the dialog closes. @type {AbortController | null} */
		let loading = null;
		/** Set once a preview has failed: the next submit goes to the server as a page. */
		let fallBack = false;

		dialog
			.querySelector("[data-close-dialog]")
			?.addEventListener("click", () => dialog.close());
		// A click on the backdrop lands on the dialog itself; one on what's in it doesn't.
		dialog.addEventListener(
			"click",
			(event) => event.target === dialog && dialog.close(),
		);
		dialog.addEventListener("close", () => loading?.abort());

		form.addEventListener("submit", async (event) => {
			const button = /** @type {SubmitEvent} */ (event).submitter;
			if (
				fallBack ||
				!(button instanceof HTMLButtonElement) ||
				button.value !== "preview"
			)
				return;
			event.preventDefault();
			loading?.abort();
			const current = (loading = new AbortController());
			body.textContent = "Loading the preview…";
			body.setAttribute("aria-busy", "true");
			if (!dialog.open) dialog.showModal();
			try {
				const res = await fetch(url, {
					method: "POST",
					body: new FormData(form),
					signal: current.signal,
				});
				// 400: what's wrong with the draft, to show. A redirect (to log in) or an error: not for here.
				if (res.redirected || (!res.ok && res.status !== 400))
					throw new Error(`Preview: ${res.status}`);
				const html = await res.text();
				if (current.signal.aborted) return;
				// From our own server, cleaned and escaped there, and the page's CSP blocks inline scripts.
				// nosemgrep: insecure-innerhtml, insecure-document-method
				body.innerHTML = html;
				body.removeAttribute("aria-busy");
			} catch {
				if (current.signal.aborted) return;
				fallBack = true;
				dialog.close();
				form.requestSubmit(button);
			}
		});
	}

	/**
	 * The Insert field menu in the toolbar: a menu button, for touch screens and anyone who'd rather
	 * not type `{{`. The chip goes where the cursor was when the menu opened.
	 */
	function setUpFieldMenu() {
		const button = /** @type {HTMLButtonElement} */ (
			document.getElementById("field-menu-button")
		);
		const menu = /** @type {HTMLElement} */ (
			document.getElementById("field-menu")
		);
		const items = /** @type {HTMLButtonElement[]} */ ([
			...menu.querySelectorAll('[role="menuitem"]'),
		]);
		/** @type {Range | null} */
		let range = null;

		/** @param {number} index */
		const focusItem = (index) =>
			items[(index + items.length) % items.length]?.focus();
		/** @param {boolean} [returnFocus] */
		const close = (returnFocus) => {
			if (menu.hidden) return;
			menu.hidden = true;
			button.setAttribute("aria-expanded", "false");
			if (returnFocus) button.focus();
		};
		/** @param {number} index */
		const open = (index) => {
			range = element.editor.getSelectedRange();
			menu.hidden = false;
			button.setAttribute("aria-expanded", "true");
			focusItem(index);
		};

		button.addEventListener("click", () =>
			menu.hidden ? open(0) : close(),
		);
		button.addEventListener("keydown", (event) => {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				open(event.key === "ArrowDown" ? 0 : -1);
			}
		});
		menu.addEventListener("keydown", (event) => {
			const index = items.indexOf(
				/** @type {HTMLButtonElement} */ (document.activeElement),
			);
			// A Map, not an object: `in` would also find inherited properties such as toString.
			/** @type {Map<string, () => void>} */
			const keys = new Map([
				["ArrowDown", () => focusItem(index + 1)],
				["ArrowUp", () => focusItem(index - 1)],
				["Home", () => focusItem(0)],
				["End", () => focusItem(-1)],
				["Escape", () => close(true)],
				["Tab", () => close()],
			]);
			const action = keys.get(event.key);
			if (!action) return;
			if (event.key !== "Tab") event.preventDefault();
			action();
		});
		for (const item of items) {
			item.addEventListener("click", () => {
				const label = labels.get(item.dataset.field ?? "");
				close();
				if (label === undefined) return;
				if (range) element.editor.setSelectedRange(range);
				element.editor.insertAttachment(
					chip({ name: item.dataset.field ?? "", label }),
				);
				element.focus();
			});
		}
		document.addEventListener("click", (event) => {
			const target = /** @type {Node} */ (event.target);
			if (!menu.contains(target) && !button.contains(target)) close();
		});
	}

	/**
	 * Typing `{{` in the editor offers the placeholders this message can use, narrowed down as the
	 * name's typed: ↑ and ↓ to choose, Enter or Tab to put it in as a chip (in place of what was
	 * typed), Esc to carry on typing. It sits under the cursor.
	 */
	function setUpSuggestions() {
		const list = document.createElement("ul");
		list.id = "field-suggestions";
		list.className = "field-suggestions";
		list.setAttribute("role", "listbox");
		list.setAttribute("aria-label", "Fields");
		list.hidden = true;
		element.setAttribute("aria-autocomplete", "list");
		element.setAttribute("aria-controls", list.id);

		/** @type {Placeholder[]} */
		let matches = [];
		let active = 0;
		/** Where the `{{` starts and the cursor is, while the list is open. @type {Range | null} */
		let typed = null;
		/** Esc closes it until something else is typed: the text before the cursor when it was pressed. */
		let dismissed = "";

		const close = () => {
			list.hidden = true;
			typed = null;
			element.removeAttribute("aria-activedescendant");
		};

		const show = () => {
			list.replaceChildren(
				...matches.map((placeholder, i) => {
					const option = document.createElement("li");
					option.id = `field-suggestion-${i}`;
					option.setAttribute("role", "option");
					option.setAttribute("aria-selected", String(i === active));
					option.textContent = placeholder.label;
					// mousedown, not click: the editor keeps its focus and its cursor.
					option.addEventListener("mousedown", (event) => {
						event.preventDefault();
						pick(placeholder);
					});
					return option;
				}),
			);
			element.setAttribute(
				"aria-activedescendant",
				`field-suggestion-${active}`,
			);
			list.hidden = false;
		};

		/** @param {Placeholder} placeholder */
		const pick = (placeholder) => {
			if (!typed) return;
			const at = typed;
			close();
			element.editor.setSelectedRange(at);
			element.editor.insertAttachment(chip(placeholder));
		};

		/** Puts the list just under the `{{`, inside the editor's box. @param {number} position */
		const place = (position) => {
			const box = /** @type {HTMLElement} */ (
				holder
			).getBoundingClientRect();
			const at = element.editor.getClientRectAtPosition(position);
			const below = at ?? element.getBoundingClientRect();
			const left = at ? at.left - box.left : 0;
			list.style.top = `${below.bottom - box.top + 4}px`;
			list.style.left = `${Math.max(0, Math.min(left, box.width - list.offsetWidth))}px`;
		};

		const update = () => {
			const [start, end] = element.editor.getSelectedRange();
			const before =
				start === end
					? element.editor.getDocument().toString().slice(0, start)
					: "";
			const match = TYPING_PLACEHOLDER.exec(before);
			if (!match || before === dismissed) return close();
			dismissed = "";
			const query = match[1].toLowerCase();
			matches = placeholders.filter(
				(p) =>
					p.name.includes(query) ||
					p.label.toLowerCase().includes(query.replaceAll("_", " ")),
			);
			if (matches.length === 0) return close();
			active = Math.min(active, matches.length - 1);
			if (!typed || typed[0] !== start - match[0].length) active = 0;
			typed = [start - match[0].length, start];
			show();
			place(typed[0]);
		};

		element.addEventListener("trix-change", update);
		element.addEventListener("trix-selection-change", update);
		element.addEventListener("trix-blur", close);

		// On the document, capturing: before Trix sees the key, so Enter picks rather than starting a new line.
		document.addEventListener(
			"keydown",
			(event) => {
				if (
					list.hidden ||
					!(event.target instanceof Node) ||
					!element.contains(event.target)
				)
					return;
				/** @type {Map<string, () => void>} */
				const moves = new Map([
					["ArrowDown", () => (active = (active + 1) % matches.length)],
					[
						"ArrowUp",
						() =>
							(active =
								(active - 1 + matches.length) % matches.length),
					],
					["Enter", () => pick(matches[active])],
					["Tab", () => pick(matches[active])],
					[
						"Escape",
						() => {
							const [start] = element.editor.getSelectedRange();
							dismissed = element.editor
								.getDocument()
								.toString()
								.slice(0, start);
							close();
						},
					],
				]);
				const move = moves.get(event.key);
				if (
					!move ||
					event.shiftKey ||
					event.altKey ||
					event.metaKey ||
					event.ctrlKey ||
					event.isComposing
				)
					return;
				event.preventDefault();
				event.stopImmediatePropagation();
				move();
				if (!list.hidden) show();
			},
			true,
		);

		return list;
	}
})();
