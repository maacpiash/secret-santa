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
import { MIN_DRAW_PARTICIPANTS, type UserId } from '../../domain/types'
import { mailDeps, type AppEnv } from '../../presentation/app-env'
import { audit } from '../../presentation/audit'
import { formString } from '../../presentation/http'
import { currentActor, requireUser } from '../../presentation/middleware'
import { partyError, partyIdParam, type ErrorPage, type SharedRefusal } from '../../presentation/party-pages'
import { addExclusion } from './add-exclusion'
import { getMyRecipient } from './get-my-recipient'
import { listExclusions } from './list-exclusions'
import { lockParty, type LockPartyError } from './lock-party'
import { previewDraw } from './preview-draw'
import { removeExclusion } from './remove-exclusion'
import { runDraw, type RunDrawError } from './run-draw'
import { unlockParty, type UnlockPartyError } from './unlock-party'
import { DrawConfirmPage, ExclusionsPage, RecipientPage } from './views'

type Ctx = Context<AppEnv>

export const drawRoutes = new Hono<AppEnv>()

for (const path of [
	'/parties/:id/lock',
	'/parties/:id/unlock',
	'/parties/:id/draw',
	'/parties/:id/recipient',
	'/parties/:id/exclusions',
	'/parties/:id/exclusions/*',
]) {
	drawRoutes.use(path, requireUser)
}

type DrawError = LockPartyError | UnlockPartyError | RunDrawError | 'not_drawn' | 'party_not_open'

const PAGES: Record<Exclude<DrawError, SharedRefusal>, ErrorPage> = {
	has_pending: [409, 'People are waiting', 'Approve or decline everyone waiting to join, then lock the party.'],
	party_drawn: [409, 'Already drawn', 'Names have been drawn, so the party stays locked.'],
	already_drawn: [409, 'Already drawn', 'Names have already been drawn for this party.'],
	party_not_locked: [
		409,
		'Lock the party first',
		'Lock the party before drawing names, so nobody can join or leave mid-draw.',
	],
	not_enough_participants: [
		409,
		'Not enough people',
		`At least ${MIN_DRAW_PARTICIPANTS} people need to be in the draw. Unlock the party to add people.`,
	],
	no_valid_draw: [
		409,
		"Names can't be drawn",
		"With these exclusions there's no way to draw everyone. Unlock the party, then remove some exclusions or add people.",
	],
	participants_changed: [
		409,
		'Someone just left',
		'Someone in the draw deleted their account. Nothing was drawn: check the list and try again.',
	],
	not_drawn: [409, 'Not drawn yet', "Names haven't been drawn yet. You'll get an email when they are."],
	party_not_open: [409, 'Party locked', "The party is locked, so who can't draw whom can't change. Unlock it first."],
}

drawRoutes.post('/parties/:id/lock', async c => {
	const partyId = partyIdParam(c)
	const result = await lockParty({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return partyError(c, partyId, result.error, PAGES)
	if (result.value.changed) audit(c, 'party.locked', { partyId })
	return c.redirect(`/parties/${partyId}`, 303)
})

drawRoutes.post('/parties/:id/unlock', async c => {
	const partyId = partyIdParam(c)
	const result = await unlockParty({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return partyError(c, partyId, result.error, PAGES)
	if (result.value.changed) audit(c, 'party.unlocked', { partyId })
	return c.redirect(`/parties/${partyId}`, 303)
})

drawRoutes.get('/parties/:id/draw', async c => {
	const partyId = partyIdParam(c)
	const result = await previewDraw({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return partyError(c, partyId, result.error, PAGES)
	return c.html(<DrawConfirmPage preview={result.value} />)
})

drawRoutes.post('/parties/:id/draw', async c => {
	const partyId = partyIdParam(c)
	const result = await runDraw(mailDeps(c), currentActor(c), partyId)
	// A second click, or a co-host who got there first: the draw is done either way.
	if (!result.ok && result.error === 'already_drawn') return c.redirect(`/parties/${partyId}`, 303)
	if (!result.ok) return partyError(c, partyId, result.error, PAGES)
	audit(c, 'party.drawn', { partyId, participants: result.value.participants })
	return c.redirect(`/parties/${partyId}`, 303)
})

drawRoutes.get('/parties/:id/recipient', async c => {
	const partyId = partyIdParam(c)
	const result = await getMyRecipient({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return partyError(c, partyId, result.error, PAGES)
	c.header('Cache-Control', 'no-store') // a secret: keep it out of shared caches and the back-forward cache
	return c.html(<RecipientPage data={result.value} />)
})

// ─── Exclusions: who can't draw whom (hosts only) ───────────────────────────

// The two people from the form. Ids need no format check: one that isn't a member is refused.
const pairInput = async (c: Ctx) => {
	const form = await c.req.parseBody()
	return { partyId: partyIdParam(c), a: formString(form.a) as UserId, b: formString(form.b) as UserId }
}

drawRoutes.get('/parties/:id/exclusions', async c => {
	const partyId = partyIdParam(c)
	const result = await listExclusions({ db: c.var.db }, currentActor(c), partyId)
	if (!result.ok) return partyError(c, partyId, result.error, PAGES)
	return c.html(<ExclusionsPage data={result.value} />)
})

drawRoutes.post('/parties/:id/exclusions', async c => {
	const input = await pairInput(c)
	const result = await addExclusion({ db: c.var.db }, currentActor(c), input)
	if (!result.ok) {
		const { error } = result
		if (error !== 'same_person' && error !== 'member_not_found') return partyError(c, input.partyId, error, PAGES)
		const page = await listExclusions({ db: c.var.db }, currentActor(c), input.partyId)
		if (!page.ok) return partyError(c, input.partyId, page.error, PAGES)
		const message = error === 'same_person' ? 'Pick two different people.' : 'Pick two people who are in the party.'
		return c.html(<ExclusionsPage data={page.value} error={message} />, 400)
	}
	if (result.value.added) audit(c, 'exclusion.added', { partyId: input.partyId })
	return c.redirect(`/parties/${input.partyId}/exclusions`, 303)
})

drawRoutes.post('/parties/:id/exclusions/remove', async c => {
	const input = await pairInput(c)
	const result = await removeExclusion({ db: c.var.db }, currentActor(c), input)
	if (!result.ok) return partyError(c, input.partyId, result.error, PAGES)
	if (result.value.removed) audit(c, 'exclusion.removed', { partyId: input.partyId })
	return c.redirect(`/parties/${input.partyId}/exclusions`, 303)
})
