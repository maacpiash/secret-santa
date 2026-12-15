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
import { Hono, type Context } from 'hono'
import type { PartyAccessError } from '../../application/require-party-role'
import { isPlaceholderName, kindFromSlug, MESSAGE_SLUGS, PLACEHOLDERS } from '../../domain/party-messages'
import { canCreateParties, type PartyId, type PartyMessageKind } from '../../domain/types'
import { messageTextWithTokens } from '../../infrastructure/content/render'
import { toEditorHtml, type MessageNode } from '../../infrastructure/content/sanitise'
import type { AppEnv } from '../../presentation/app-env'
import { defaultLocalPart, sendingDomain } from '../../infrastructure/email'
import { formString } from '../../presentation/http'
import { audit } from '../../presentation/audit'
import { currentActor, requireUser } from '../../presentation/middleware'
import { editorCsp, inlineScriptCsp, newNonce } from '../../presentation/security-headers'
import { MessagePage } from '../../presentation/views/message-page'
import { createParty } from './create-party'
import { deleteParty } from './delete-party'
import { disableShareLink } from './disable-share-link'
import { getParty } from './get-party'
import { listMyParties } from './list-my-parties'
import { getPartyMessages } from './get-party-messages'
import { parseMessageForm, type MessageFormErrors } from './message-form'
import {
	MESSAGE_NOTICES,
	MessageEditorPage,
	MessagePreview,
	MessagePreviewProblems,
	PartyMessagesListPage,
	ResetMessagePage,
	type MessageEditorForm,
} from './message-views'
import {
	parseGiftDetails,
	parsePartyDetails,
	reservedEmailNames,
	toPartyDetailsForm,
	type PartyDetailsForm,
} from './party-details'
import { previewPartyMessage, type MessageEditorData } from './preview-party-message'
import { resetPartyMessage } from './reset-party-message'
import { rotateShareLink } from './rotate-share-link'
import { sendTestMessage, HOURLY_TEST_EMAILS } from './send-test-message'
import { updateParty } from './update-party'
import { updatePartyMessage, type PartyMessageError } from './update-party-message'
import {
	DeletePartyPage,
	EditPartyPage,
	EMPTY_PARTY_FORM,
	HomePage,
	NewPartyPage,
	PartyPage,
	type EmailAddressHint,
	type PartyToDelete,
} from './views'

type Ctx = Context<AppEnv>

export const partyRoutes = new Hono<AppEnv>()

partyRoutes.use('/', requireUser)
partyRoutes.use('/parties', requireUser)
partyRoutes.use('/parties/*', requireUser)

// Branded at the boundary; an id that isn't a party simply matches nothing.
const partyIdParam = (c: Ctx) => c.req.param('id') as PartyId

/** `hasName`: whether the form had a name field at all (a drawn party's form doesn't). */
const readDetailsForm = async (c: Ctx): Promise<{ values: PartyDetailsForm; hasName: boolean }> => {
	const form = await c.req.parseBody()
	const values = {
		name: formString(form.name),
		budget: formString(form.budget),
		swapDate: formString(form.swapDate),
		emailName: formString(form.emailName),
	}
	return { values, hasName: typeof form.name === 'string' }
}

// The address parties send from is `<emailName>@<sending domain>`; the app's own sender name is off limits.
const parseDetails = (c: Ctx, values: PartyDetailsForm) => parsePartyDetails(values, [defaultLocalPart(c.env)])

/**
 * Every response showing the new/edit form goes through here: the form has a small inline script
 * that shows the address party emails will come from as the host types, so the response gets
 * the policy that allows that script, by a nonce fresh for this response.
 */
function detailsPage(c: Ctx, page: (email: EmailAddressHint) => Parameters<Ctx['html']>[0], status: 200 | 400 = 200) {
	const nonce = newNonce()
	c.header('Content-Security-Policy', inlineScriptCsp(nonce))
	return c.html(
		page({ domain: sendingDomain(c.env), reserved: reservedEmailNames([defaultLocalPart(c.env)]), nonce }),
		status
	)
}

const notFound = (c: Ctx) =>
	c.html(<MessagePage title="Party not found" message="That party doesn't exist, or you're not in it." />, 404)

function accessError(c: Ctx, error: PartyAccessError | 'party_drawn' | 'party_not_open', partyId: PartyId) {
	const back = `/parties/${partyId}`
	switch (error) {
		case 'party_not_found':
			return notFound(c)
		case 'forbidden':
			return c.html(
				<MessagePage title="Hosts only" message="Only the party's hosts can do that." backTo={back} />,
				403
			)
		case 'party_drawn':
			return c.html(
				<MessagePage
					title="Already drawn"
					message="Names have been drawn, so only the budget and the swap date can change now."
					backTo={`${back}/edit`}
				/>,
				409
			)
		case 'party_not_open':
			return c.html(
				<MessagePage
					title="Party locked"
					message="Unlock the party before making a share link."
					backTo={back}
				/>,
				409
			)
	}
}

// ─── Home: my parties ───────────────────────────────────────────────────────

partyRoutes.get('/', async (c) => {
	const actor = currentActor(c)
	const parties = await listMyParties({ db: c.var.db }, actor)
	return c.html(
		<HomePage
			userName={c.var.user!.name}
			parties={parties}
			canCreate={canCreateParties(actor.role)}
			notice={c.req.query('deleted') ? 'The party has been deleted.' : undefined}
		/>
	)
})

// ─── Create ─────────────────────────────────────────────────────────────────

partyRoutes.get('/parties/new', (c) => {
	if (!canCreateParties(currentActor(c).role)) return notFound(c) // like admin pages: don't advertise it
	return detailsPage(c, (email) => <NewPartyPage values={EMPTY_PARTY_FORM} email={email} />)
})

partyRoutes.post('/parties', async (c) => {
	const { values } = await readDetailsForm(c)
	const parsed = parseDetails(c, values)
	if (!parsed.ok)
		return detailsPage(c, (email) => <NewPartyPage values={values} errors={parsed.errors} email={email} />, 400)

	const result = await createParty({ db: c.var.db }, currentActor(c), parsed.value)
	if (!result.ok) return notFound(c)
	audit(c, 'party.created', { partyId: result.value.partyId })
	return c.redirect(`/parties/${result.value.partyId}`, 303)
})

// ─── View / edit ────────────────────────────────────────────────────────────

partyRoutes.get('/parties/:id', async (c) => {
	const result = await getParty({ db: c.var.db }, currentActor(c), partyIdParam(c))
	if (!result.ok) return notFound(c)
	return c.html(<PartyPage page={result.value} />)
})

partyRoutes.get('/parties/:id/edit', async (c) => {
	const partyId = partyIdParam(c)
	const result = await getParty({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return notFound(c)
	// Only for showing the form; updateParty checks again on submit.
	if (!result.value.management) return accessError(c, 'forbidden', partyId)
	const values = toPartyDetailsForm(result.value.party)
	// Drawn: only the budget and swap date, and no script (the email address can't change).
	if (result.value.party.status === 'drawn') return c.html(<EditPartyPage partyId={partyId} values={values} drawn />)
	return detailsPage(c, (email) => <EditPartyPage partyId={partyId} values={values} email={email} />)
})

partyRoutes.post('/parties/:id', async (c) => {
	const partyId = partyIdParam(c)
	const { values, hasName } = await readDetailsForm(c)
	// A drawn party's form has only the budget and swap date: no name field at all (the full form
	// always sends one, if empty). updateParty still refuses the full details once drawn.
	if (!hasName) {
		const gift = parseGiftDetails(values)
		if (!gift.ok) return c.html(<EditPartyPage partyId={partyId} values={values} errors={gift.errors} drawn />, 400)
		const result = await updateParty({ db: c.var.db }, currentActor(c), { partyId, details: gift.value })
		if (!result.ok) return accessError(c, result.error, partyId)
		audit(c, 'party.updated', { partyId })
		return c.redirect(`/parties/${partyId}`, 303)
	}
	const parsed = parseDetails(c, values)
	if (!parsed.ok)
		return detailsPage(
			c,
			(email) => <EditPartyPage partyId={partyId} values={values} errors={parsed.errors} email={email} />,
			400
		)

	const result = await updateParty({ db: c.var.db }, currentActor(c), { partyId, details: parsed.value })
	if (!result.ok) return accessError(c, result.error, partyId)
	audit(c, 'party.updated', { partyId })
	return c.redirect(`/parties/${partyId}`, 303)
})

// ─── Share link ─────────────────────────────────────────────────────────────

// Answers with the page itself instead of the usual 303: the raw token exists only in this
// response (we store its hash), and putting it in a redirect URL would leak it into history and logs.
partyRoutes.post('/parties/:id/share-link', async (c) => {
	const partyId = partyIdParam(c)
	const actor = currentActor(c)
	const result = await rotateShareLink({ db: c.var.db }, actor, partyId)
	if (!result.ok) return accessError(c, result.error, partyId)
	audit(c, 'share_link.created', { partyId })

	const page = await getParty({ db: c.var.db }, actor, partyId)
	if (!page.ok) return notFound(c)
	const link = new URL(`/p/${result.value.token}`, c.env.BETTER_AUTH_URL).toString()
	c.header('Cache-Control', 'no-store')
	return c.html(<PartyPage page={page.value} newShareLink={link} />)
})

partyRoutes.post('/parties/:id/share-link/disable', async (c) => {
	const partyId = partyIdParam(c)
	const result = await disableShareLink({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return accessError(c, result.error, partyId)
	audit(c, 'share_link.disabled', { partyId })
	return c.redirect(`/parties/${partyId}`, 303)
})

// ─── Delete ─────────────────────────────────────────────────────────────────

/** The party, as the confirmation shows it, for a host; otherwise the error page to answer with. */
async function partyToDelete(c: Ctx, partyId: PartyId): Promise<PartyToDelete | Response> {
	const result = await getParty({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return notFound(c)
	const { party, management } = result.value
	if (!management) return accessError(c, 'forbidden', partyId)
	return { id: party.id, name: party.name, status: party.status, people: management.members.length }
}

// The confirmation as a page: for browsers without popovers, and to show errors.
partyRoutes.get('/parties/:id/delete', async (c) => {
	const party = await partyToDelete(c, partyIdParam(c))
	return party instanceof Response ? party : c.html(<DeletePartyPage party={party} />)
})

partyRoutes.post('/parties/:id/delete', async (c) => {
	const partyId = partyIdParam(c)
	if (formString((await c.req.parseBody()).confirm) !== 'DELETE') {
		const party = await partyToDelete(c, partyId)
		if (party instanceof Response) return party
		return c.html(<DeletePartyPage party={party} error="Type DELETE, in capitals, to confirm." />, 400)
	}
	const result = await deleteParty({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return accessError(c, result.error, partyId)
	audit(c, 'party.deleted', { partyId })
	return c.redirect('/?deleted=1', 303)
})

// ─── Party messages ─────────────────────────────────────────────────────────
// Hosts write the invite email, the draw email and the reveal page's note in their own words.

/** null: not one of ours, so a 404. */
const messageKindParam = (c: Ctx) => kindFromSlug(c.req.param('slug') ?? '')
const messageUrl = (partyId: PartyId, kind: PartyMessageKind) => `/parties/${partyId}/messages/${MESSAGE_SLUGS[kind]}`
const messageDeps = (c: Ctx) => ({ db: c.var.db, mailer: c.var.mailer, baseUrl: c.env.BETTER_AUTH_URL })

const pageNotFound = (c: Ctx) => c.html(<MessagePage title="Not found" message="There's nothing here." />, 404)

function messageError(c: Ctx, error: PartyMessageError, partyId: PartyId, kind: PartyMessageKind) {
	if (error !== 'not_editable') return accessError(c, error, partyId)
	return c.html(
		<MessagePage
			title="Can't change it now"
			message="This message can't be changed any more: it has gone out already, or it only goes out while the party is open."
			backTo={messageUrl(partyId, kind)}
		/>,
		409
	)
}

/** The form's fields, from a message: placeholders as chips for the editor, as `{{name}}` in the plain text box. */
const editorForm = (message: {
	subject: string | null
	buttonLabel: string | null
	body: MessageNode[]
}): MessageEditorForm => ({
	subject: message.subject ?? '',
	buttonLabel: message.buttonLabel ?? '',
	editorHtml: toEditorHtml(message.body, (name) => (isPlaceholderName(name) ? PLACEHOLDERS[name].label : null)),
	bodyText: messageTextWithTokens(message.body),
})

/**
 * Every response showing the editor goes through here: when the message can change, the page
 * loads Trix and our editor script, so it gets the policy that allows those, by a fresh nonce.
 */
function editorPage(
	c: Ctx,
	data: MessageEditorData,
	opts: {
		form?: MessageEditorForm
		errors?: MessageFormErrors
		notice?: string
		problem?: string
		previewed?: boolean
	} = {},
	status: 200 | 400 | 429 = 200
) {
	const nonce = data.editable ? newNonce() : null
	if (nonce) c.header('Content-Security-Policy', editorCsp(nonce))
	return c.html(
		<MessageEditorPage
			data={data}
			form={opts.form ?? editorForm(data.message)}
			errors={opts.errors}
			notice={opts.notice}
			problem={opts.problem}
			previewed={opts.previewed ?? false}
			nonce={nonce}
		/>,
		status
	)
}

partyRoutes.get('/parties/:id/messages', async (c) => {
	const partyId = partyIdParam(c)
	const result = await getPartyMessages({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return accessError(c, result.error, partyId)
	return c.html(<PartyMessagesListPage data={result.value} />)
})

partyRoutes.get('/parties/:id/messages/:slug', async (c) => {
	const partyId = partyIdParam(c)
	const kind = messageKindParam(c)
	if (!kind) return pageNotFound(c)
	const result = await previewPartyMessage(messageDeps(c), currentActor(c), { partyId, kind })
	if (!result.ok) return accessError(c, result.error, partyId)
	const done = c.req.query('done') ?? ''
	return editorPage(c, result.value, {
		notice: Object.hasOwn(MESSAGE_NOTICES, done)
			? MESSAGE_NOTICES[done as keyof typeof MESSAGE_NOTICES]
			: undefined,
	})
})

/** The editor's form. Sent as multipart, so text in any script isn't tripled in size by URL-encoding (the body limit is 64 KB). */
async function readMessageForm(c: Ctx, kind: PartyMessageKind) {
	const form = await c.req.parseBody()
	const parsed = await parseMessageForm(kind, {
		subject: formString(form.subject),
		buttonLabel: formString(form.button_label),
		// Only the editor script sends body_html; without it, the plain text box.
		bodyHtml: typeof form.body_html === 'string' ? form.body_html : null,
		bodyText: formString(form.body_text),
	})
	return { intent: formString(form.intent), parsed }
}

// One form, three buttons: save it, preview it, or email it to yourself. With JavaScript, the
// editor script previews in a dialog instead (the route below), and this page isn't sent again.
partyRoutes.post('/parties/:id/messages/:slug', async (c) => {
	const partyId = partyIdParam(c)
	const kind = messageKindParam(c)
	if (!kind) return pageNotFound(c)
	const actor = currentActor(c)
	const { intent, parsed } = await readMessageForm(c, kind)

	if (!parsed.ok) {
		const page = await previewPartyMessage(messageDeps(c), actor, { partyId, kind })
		if (!page.ok) return accessError(c, page.error, partyId)
		return editorPage(c, page.value, { form: editorForm(parsed.values), errors: parsed.errors }, 400)
	}
	const { draft } = parsed

	if (intent === 'preview' || intent === 'test') {
		let notice: string | undefined
		let problem: string | undefined
		if (intent === 'test') {
			const sent = await sendTestMessage(messageDeps(c), actor, { partyId, draft })
			if (sent.ok) {
				audit(c, 'party_message.test_sent', { partyId, kind })
				notice = `Test sent to ${sent.value.to}. Its button opens the party page.`
			} else if (sent.error === 'too_many_tests') {
				problem = `You've sent ${HOURLY_TEST_EMAILS} test emails in the last hour. Try again later.`
			} else if (sent.error !== 'not_an_email') {
				return messageError(c, sent.error, partyId, kind)
			}
		}
		const page = await previewPartyMessage(messageDeps(c), actor, { partyId, kind, draft })
		if (!page.ok) return accessError(c, page.error, partyId)
		return editorPage(
			c,
			page.value,
			{ form: editorForm(draft), notice, problem, previewed: intent === 'preview' },
			problem ? 429 : 200
		)
	}

	const result = await updatePartyMessage({ db: c.var.db }, actor, { partyId, draft })
	if (!result.ok) return messageError(c, result.error, partyId, kind)
	audit(c, 'party_message.updated', { partyId, kind })
	return c.redirect(`${messageUrl(partyId, kind)}?done=saved`, 303)
})

// The editor script's Preview: the same form, and back comes only the preview (or what's wrong
// with the draft), for its dialog. Saves nothing. Hosts only, checked before anything is shown.
partyRoutes.post('/parties/:id/messages/:slug/preview', async (c) => {
	const partyId = partyIdParam(c)
	const kind = messageKindParam(c)
	if (!kind) return pageNotFound(c)
	const { parsed } = await readMessageForm(c, kind)
	const page = await previewPartyMessage(messageDeps(c), currentActor(c), {
		partyId,
		kind,
		draft: parsed.ok ? parsed.draft : undefined,
	})
	if (!page.ok) return accessError(c, page.error, partyId)
	if (!parsed.ok) return c.html(<MessagePreviewProblems errors={parsed.errors} />, 400)
	return c.html(<MessagePreview data={page.value} />)
})

// The confirmation page, for browsers without the Popover API.
partyRoutes.get('/parties/:id/messages/:slug/reset', async (c) => {
	const partyId = partyIdParam(c)
	const kind = messageKindParam(c)
	if (!kind) return pageNotFound(c)
	const result = await getPartyMessages({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return accessError(c, result.error, partyId)
	return c.html(<ResetMessagePage partyId={partyId} kind={kind} />)
})

partyRoutes.post('/parties/:id/messages/:slug/reset', async (c) => {
	const partyId = partyIdParam(c)
	const kind = messageKindParam(c)
	if (!kind) return pageNotFound(c)
	const result = await resetPartyMessage({ db: c.var.db }, currentActor(c), { partyId, kind })
	if (!result.ok) return messageError(c, result.error, partyId, kind)
	audit(c, 'party_message.reset', { partyId, kind })
	return c.redirect(`${messageUrl(partyId, kind)}?done=reset`, 303)
})
