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
import { describe, expect, it } from 'vitest'
import {
	decodeEntities,
	isBlank,
	parseMessageHtml,
	placeholderNames,
	PLACEHOLDER_CONTENT_TYPE,
	textLength,
	textToMessageHtml,
	toEditorHtml,
	toStoredHtml,
} from './sanitise'

const clean = async (html: string) => toStoredHtml(await parseMessageHtml(html))

/** A placeholder chip as Trix writes it when the form is sent (see getData in Trix's attachment view). */
const trixChip = (field: string, contentType = PLACEHOLDER_CONTENT_TYPE) => {
	const json = JSON.stringify({ content: '<span class="placeholder-chip">Guest name</span>', contentType, field })
		.replaceAll('<', '\\u003c')
		.replaceAll('>', '\\u003e')
		.replaceAll('"', '&quot;')
	return `<figure data-trix-attachment="${json}" data-trix-content-type="${contentType}" class="attachment attachment--content"><span class="placeholder-chip">Guest name</span><figcaption class="attachment__caption"></figcaption></figure>`
}

describe('parseMessageHtml keeps what Trix writes', () => {
	it('paragraphs, line breaks, bold, italics, links and lists, stored with <p> for paragraphs', async () => {
		const html =
			'<div>Hi <strong>there</strong><br><em>you</em> <a href="https://example.com/x?a=1&amp;b=2">a link</a></div>' +
			'<ul><li>one</li><li>two<ul><li>nested</li></ul></li></ul><ol><li>first</li></ol>'
		const stored = html.replace('<div>', '<p>').replace('</div>', '</p>')
		expect(await clean(html)).toBe(stored)
		expect(await clean(stored)).toBe(stored)
	})

	it('turns placeholder chips into {{name}}, wherever they are', async () => {
		expect(
			await clean(`<div>Hi ${trixChip('guest_name')}, it's <strong>${trixChip('party_name')}</strong></div>`)
		).toBe('<p>Hi {{guest_name}}, it&#39;s <strong>{{party_name}}</strong></p>')
	})

	it('reads {{name}} typed as text as a placeholder too, and leaves near misses as text', async () => {
		const tree = await parseMessageHtml(
			'<div>{{party_name}} {{ party_name }} {{Party}} {party_name} {{made_up}}</div>'
		)
		expect(placeholderNames(tree)).toEqual(['party_name', 'made_up'])
		expect(toStoredHtml(tree)).toBe('<p>{{party_name}} {{ party_name }} {{Party}} {party_name} {{made_up}}</p>')
	})

	it('normalises b, i and div to strong, em and p', async () => {
		expect(await clean('<div>a</div><p>b</p><div><b>c</b><i>d</i></div>')).toBe(
			'<p>a</p><p>b</p><p><strong>c</strong><em>d</em></p>'
		)
	})
})

describe('parseMessageHtml removes everything else', () => {
	it('drops scripts, styles, frames, images, forms and their content', async () => {
		const html =
			'<div>a<script>alert(1)</script>b<style>*{color:red}</style>c</div>' +
			'<iframe src="https://evil.example"></iframe><img src="https://tracker.example/p.gif" onerror="alert(1)">' +
			'<form action="https://evil.example"><input name="password"><button>Log in</button></form>' +
			'<svg><script>alert(2)</script></svg><math><mi>x</mi></math><template><div>t</div></template>' +
			'<noscript>n</noscript><textarea>t</textarea><select><option>o</option></select><title>t</title><object>o</object>'
		expect(await clean(html)).toBe('<p>abc</p>')
	})

	it('drops every attribute but a link’s address', async () => {
		const html =
			'<div onclick="alert(1)" style="color:red" class="x" id="y" data-x="1" dir="rtl">' +
			'<a href="https://example.com/" target="_blank" onmouseover="alert(1)" style="x">l</a></div>'
		expect(await clean(html)).toBe('<p><a href="https://example.com/">l</a></p>')
	})

	it('keeps only https links; other links become their text', async () => {
		const links = [
			'http://example.com/',
			'mailto:ann@example.test',
			'tel:+61400000000',
			'ftp://example.com/',
			'javascript:alert(1)',
			'JaVaScRiPt:alert(1)',
			' javascript:alert(1)',
			'&#106;avascript:alert(1)',
			'java&#x09;script:alert(1)',
			'data:text/html,<script>alert(1)</script>',
			'vbscript:x',
			'/relative',
			'//evil.example',
			'#top',
			'',
			`https://example.com/${'a'.repeat(2_000)}`,
		]
		for (const href of links) expect(await clean(`<div><a href="${href}">text</a></div>`), href).toBe('<p>text</p>')
		expect(await clean('<div><a>no address</a></div>')).toBe('<p>no address</p>')
		expect(await clean('<div><a href="HTTPS://Example.COM">ok</a></div>')).toBe(
			'<p><a href="https://example.com/">ok</a></p>'
		)
	})

	it('never keeps a link with a placeholder in it: they fill in text, never a link', async () => {
		const links = [
			'https://example.com/{{party_name}}',
			'https://{{guest_name}}.example.com/',
			'https://example.com/?q=&#123;&#123;x}}',
		]
		for (const href of links) expect(await clean(`<div><a href="${href}">text</a></div>`), href).toBe('<p>text</p>')
	})

	it('keeps a link’s address inside its attribute', async () => {
		expect(await clean('<div><a href="https://example.com/&quot;onmouseover=&quot;alert(1)">x</a></div>')).toBe(
			'<p><a href="https://example.com/%22onmouseover=%22alert(1)">x</a></p>'
		)
		expect(await clean('<div><a href="https://example.com/?q=&quot;&gt;&lt;script&gt;">x</a></div>')).toBe(
			'<p><a href="https://example.com/?q=%22%3E%3Cscript%3E">x</a></p>'
		)
	})

	it('unwraps tags it doesn’t know, keeping their text', async () => {
		expect(
			await clean(
				'<div><span style="x">a</span><font color="red">b</font><u>c</u><del>d</del><code>e</code></div>'
			)
		).toBe('<p>abcde</p>')
	})

	it('unwraps tags named after what every object has, such as <constructor>', async () => {
		expect(await clean('<p>a<constructor>b</constructor>c</p>')).toBe('<p>abc</p>')
	})

	it('unwraps quotes and code blocks: their text joins the paragraph around it', async () => {
		expect(await clean('<p>a</p><blockquote>quoted</blockquote><pre>code</pre>')).toBe('<p>a</p><p>quotedcode</p>')
	})

	it('drops comments, and other figures with their content', async () => {
		expect(await clean('<div>a<!-- <script>alert(1)</script> -->b</div>')).toBe('<p>ab</p>')
		expect(await clean(`<div>a${trixChip('guest_name', 'image/png')}b</div>`)).toBe('<p>ab</p>')
		expect(await clean('<div>a<figure data-trix-attachment="{not json">x</figure>b</div>')).toBe('<p>ab</p>')
		expect(await clean(`<div>a${trixChip('Guest-Name')}b</div>`)).toBe('<p>ab</p>')
		expect(await clean('<div>a<figure><img src="x"><figcaption>c</figcaption></figure>b</div>')).toBe('<p>ab</p>')
	})

	it('decodes entities and escapes text again, so markup typed as text stays text', async () => {
		expect(await clean('<div>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &#x1F384; &#127877; &copy;</div>')).toBe(
			'<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; 🎄 🎅 &amp;copy;</p>'
		)
		expect(decodeEntities('&#0; &#xD800; &#x110000; &nbsp;')).toBe('� � �  ')
	})

	it('collapses spaces that meet across a tag it took out', async () => {
		expect(await clean('<p>a <span> b</span> <u> c</u></p>')).toBe('<p>a b c</p>')
	})

	it('drops bidi controls and control characters, and collapses whitespace', async () => {
		expect(await clean('<div>a\u202eb\u2066c\u0000d\u0007e\n\n   f  g\u00a0\u00a0h</div>')).toBe(
			'<p>abcde f g\u00a0\u00a0h</p>'
		)
	})
})

describe('parseMessageHtml keeps one heading level', () => {
	it('keeps <h2>, and makes any other heading one', async () => {
		expect(await clean('<h2>Gift <strong>ideas</strong> for {{guest_name}}</h2><div>text</div>')).toBe(
			'<h2>Gift <strong>ideas</strong> for {{guest_name}}</h2><p>text</p>'
		)
		expect(await clean('<h1>a</h1><h3>b</h3><h6 class="x">c</h6>')).toBe('<h2>a</h2><h2>b</h2><h2>c</h2>')
	})

	it('never puts a block inside a heading, or a heading inside a paragraph', async () => {
		expect(await clean('<h2>a<ul><li>b</li></ul>c</h2>')).toBe('<h2>a</h2><ul><li>b</li></ul><p>c</p>')
		expect(await clean('<p>a<h2>b</h2>c</p>')).toBe('<p>a</p><h2>b</h2><p>c</p>')
		expect(await clean('<h2>a<h2>b</h2></h2>')).toBe('<h2>a</h2><h2>b</h2>')
		expect(await clean('<strong><h2>inline</h2></strong>')).toBe('<p><strong>inline</strong></p>')
	})

	it('drops an empty heading', async () => {
		expect(await clean('<h2></h2><h2><br></h2>x')).toBe('<h2><br></h2><p>x</p>')
	})

	it('goes to the editor as an <h2>, and comes back the same', async () => {
		const tree = await parseMessageHtml('<h2>Title</h2><p>Body</p>')
		expect(toEditorHtml(tree, () => null)).toBe('<h2>Title</h2><div>Body</div>')
		expect(await parseMessageHtml(toEditorHtml(tree, () => null))).toEqual(tree)
	})
})

describe('parseMessageHtml always gives a balanced tree', () => {
	it('closes what was left open and ignores stray end tags', async () => {
		expect(await clean('<div><strong>bold <em>both')).toBe('<p><strong>bold <em>both</em></strong></p>')
		expect(await clean('</div></strong>text</a>')).toBe('<p>text</p>')
		expect(await clean('<ul><li>a<li>b</ul>after')).toBe('<ul><li>a</li><li>b</li></ul><p>after</p>') // as a browser reads it
	})

	it('wraps loose text in a paragraph, and never puts a block inside one', async () => {
		expect(await clean('loose <strong>text</strong><div>block</div>more')).toBe(
			'<p>loose <strong>text</strong></p><p>block</p><p>more</p>'
		)
		// As a browser reads it: a block starting closes the paragraph, and its end tag is then a stray.
		expect(await clean('<p>a<ul><li>b</li></ul>c</p>d')).toBe('<p>a</p><ul><li>b</li></ul><p>cd</p>')
		expect(await clean('<div>a<div>b</div>c</div>')).toBe('<p>a</p><p>b</p><p>c</p>')
		expect(await clean('<ul><li><div>in an item</div></li></ul>')).toBe('<ul><li><p>in an item</p></li></ul>')
	})

	it('keeps blocks out of inline tags, links out of links, and list items in lists', async () => {
		expect(await clean('<div><strong>a<div>b</div>c</strong></div>')).toBe('<p><strong>abc</strong></p>')
		expect(await clean('<div><a href="https://a.example/">1<a href="https://b.example/">2</a>3</a></div>')).toBe(
			'<p><a href="https://a.example/">123</a></p>'
		)
		expect(await clean('<li>not in a list</li><blockquote><li>nor here</li></blockquote>')).toBe(
			'<p>not in a list</p><p>nor here</p>'
		)
	})

	it('keeps a self-closing tag open until its parent closes', async () => {
		expect(await clean('<div><strong/>bold</div><p>after</p>')).toBe('<p><strong>bold</strong></p><p>after</p>')
	})

	it('drops a figure whose attachment JSON is not an object, and text that is only control characters', async () => {
		expect(await clean('<p>a</p><figure data-trix-attachment="5">x</figure><p>b</p>')).toBe('<p>a</p><p>b</p>')
		expect(await clean('<p>a</p>\u0007<p>b</p>')).toBe('<p>a</p><p>b</p>')
	})

	it('drops the rest of the document after a script that never ends', async () => {
		expect(await clean('<div>a</div><script>alert(1)<div>b</div>')).toBe('<p>a</p>')
	})

	it('drops empty bold, links and paragraphs, then reads the text either side as one', async () => {
		const tree = await parseMessageHtml(
			'<div>{{guest_<strong></strong>name}} <a href="https://x.example/"></a>!</div><p></p><div></div>'
		)
		expect(placeholderNames(tree)).toEqual(['guest_name']) // so it's checked like any other placeholder
		expect(toStoredHtml(tree)).toBe('<p>{{guest_name}} !</p>')
	})

	it('cleans what it has already cleaned to the same thing', async () => {
		// Random soup of fragments: whatever comes out, cleaning it again changes nothing.
		const parts = ['<div>', '</div>', '<strong>', '</strong>', '<em>', '</a>', '<a href="https://x.example/">', '<ul>', '<li>', '</li>',
      '</ul>', '<blockquote>', '</blockquote>', '<h1>', '<h2>', '</h2>', '</p>', '<br>', '{', '}', '{{', '}}', 'a', '_', ' ', '&amp;', '<', '>', '"', trixChip('guest_name'),
      '<script>', '</script>', '<span>', '<li>', '<p>', ' ', '{{party_name}}'] // prettier-ignore
		let seed = 7
		const random = (n: number) => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31), seed % n)
		for (let round = 0; round < 300; round++) {
			const html = Array.from({ length: 1 + random(40) }, () => parts[random(parts.length)]).join('')
			const once = await clean(html)
			expect(await clean(once), html).toBe(once)
			const tree = await parseMessageHtml(once)
			expect(await parseMessageHtml(toEditorHtml(tree, name => name)), html).toEqual(tree) // and through the editor
		}
	})
})

describe('toEditorHtml', () => {
	it('writes paragraphs as Trix’s <div>s, placeholders as Trix chips, and unknown ones as text', async () => {
		const tree = await parseMessageHtml('<p>Hi {{guest_name}} {{made_up}}</p>')
		const html = toEditorHtml(tree, name => (name === 'guest_name' ? 'Guest <name>' : null))
		expect(html).toBe(
			'<div>Hi <figure data-trix-attachment="{&quot;content&quot;:&quot;\\u003cspan class=\\&quot;placeholder-chip\\&quot;\\u003eGuest &amp;lt;name&amp;gt;\\u003c/span\\u003e&quot;,&quot;contentType&quot;:&quot;application/vnd.santa.placeholder&quot;,&quot;field&quot;:&quot;guest_name&quot;}" data-trix-content-type="application/vnd.santa.placeholder"></figure> {{made_up}}</div>'
		)
		expect(toStoredHtml(await parseMessageHtml(html))).toBe('<p>Hi {{guest_name}} {{made_up}}</p>')
	})
})

describe('textToMessageHtml (the editor without JavaScript)', () => {
	it('makes paragraphs from blank lines and line breaks from the rest', async () => {
		const html = textToMessageHtml('Hi {{guest_name}},\r\n\r\nLine one\nline <two> & three\n \n\n\nBye  ')
		expect(html).toBe('<p>Hi {{guest_name}},</p><p>Line one<br>line &lt;two&gt; &amp; three</p><p>Bye</p>')
		expect(await clean(html)).toBe(html)
		expect(textToMessageHtml(' \n\n ')).toBe('')
	})
})

describe('measuring', () => {
	it('counts the text people read, not markup or placeholders', async () => {
		const tree = await parseMessageHtml(
			'<div><strong>Héllo</strong> 🎄 <a href="https://x.example/">x</a>{{party_name}}</div><ul><li>ab</li></ul>'
		)
		expect(textLength(tree)).toBe(11) // 'Héllo', ' 🎄 ', 'x', 'ab': 🎄 is one character, not two
	})

	it('knows a message with nothing to read', async () => {
		expect(isBlank(await parseMessageHtml(''))).toBe(true)
		expect(isBlank(await parseMessageHtml('<div><br></div><div>  </div><ul><li></li></ul>'))).toBe(true)
		expect(isBlank(await parseMessageHtml('<div>{{party_name}}</div>'))).toBe(false)
		expect(isBlank(await parseMessageHtml('<div>.</div>'))).toBe(false)
	})
})
