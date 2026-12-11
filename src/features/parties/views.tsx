import { MIN_DRAW_PARTICIPANTS, type MemberRole, type MemberStatus, type PartyStatus } from '../../domain/types'
import { Layout } from '../../presentation/views/layout'
import { Menu } from '../../presentation/views/menu'
import type { MyParty } from './list-my-parties'
import type { PartyPage as PartyPageData } from './get-party'
import { emailNameFor, MAX_EMAIL_NAME_LENGTH, MAX_NAME_LENGTH, type PartyDetailsErrors, type PartyDetailsForm } from './party-details'

// ─── Formatting ─────────────────────────────────────────────────────────────

const STATUS_LABELS: Record<PartyStatus, string> = { open: 'Open', locked: 'Locked', drawn: 'Drawn' }
const ROLE_LABELS: Record<MemberRole, string> = { owner: 'Host', guest: 'Guest' }

const formatBudget = (cents: number, currency: string) =>
  new Intl.NumberFormat('en-AU', { style: 'currency', currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(
    cents / 100,
  )

// UTC on both sides, so a calendar date never shifts a day with the server's time zone.
const formatDate = (isoDate: string) =>
  new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${isoDate}T00:00:00Z`),
  )

function roleText(role: MemberRole, status: MemberStatus) {
  return status === 'pending' ? 'Waiting for approval' : ROLE_LABELS[role]
}

// ─── Home ───────────────────────────────────────────────────────────────────

export function HomePage(props: { userName: string; parties: MyParty[]; canCreate: boolean; notice?: string }) {
  return (
    <Layout title="My parties">
      <h1>Hi {props.userName} 👋</h1>
      {props.notice && (
        <p>
          <strong>{props.notice}</strong>
        </p>
      )}
      {props.parties.length === 0 ? (
        <p class="muted">
          {props.canCreate ? "You're not in any parties yet. Create one to get started." : "You're not in any parties yet. Open an invite or party link to join one."}
        </p>
      ) : (
        <ul class="cards">
          {props.parties.map((p) => (
            <li>
              <a href={`/parties/${p.id}`}>
                <strong>{p.name}</strong>
                <span class="muted">
                  {roleText(p.role, p.memberStatus)} · {STATUS_LABELS[p.status]}
                  {p.swapDate && ` · ${formatDate(p.swapDate)}`}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {props.canCreate && (
        <p>
          <a class="button primary" href="/parties/new">
            Create a party
          </a>
        </p>
      )}
    </Layout>
  )
}

// ─── Create / edit ──────────────────────────────────────────────────────────

/**
 * Shown under the email name field: the address party emails will come from. `reserved`: the
 * names a party can't take (see reservedEmailNames). `nonce`: this response's CSP nonce
 * (inlineScriptCsp), for the script that keeps the address up to date as the host types.
 */
export type EmailAddressHint = { domain: string; reserved: ReadonlySet<string>; nonce: string }

// Keeps the address under the field in step with what's typed: the email name, or if that's
// blank, one made from the party name. Mirrors emailNameFor and toEmailName in party-details.ts
// (change them together). Without JavaScript the address is still right as of the page load.
const EMAIL_ADDRESS_SCRIPT = `(() => {
  const local = document.getElementById('email-local')
  const form = local.closest('form')
  const name = form.elements.namedItem('name')
  const typed = form.elements.namedItem('emailName')
  const reserved = new Set(JSON.parse(local.dataset.reserved))
  const fromName = (value) => {
    const slug = value.replace(/[\\u202A-\\u202E\\u2066-\\u2069]/g, '').normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, ${MAX_EMAIL_NAME_LENGTH}).replace(/^-+|-+$/g, '')
    if (!slug) return 'party'
    return reserved.has(slug) ? slug.slice(0, ${MAX_EMAIL_NAME_LENGTH - 6}) + '-party' : slug
  }
  form.addEventListener('input', () => {
    local.textContent = typed.value.trim().toLowerCase() || fromName(name.value)
  })
})()`

/** The budget and swap date: all a drawn party's form has. */
function GiftDetailsFields(props: { values: PartyDetailsForm; errors: PartyDetailsErrors; autofocus?: boolean }) {
  const { values, errors } = props
  return (
    <>
      <label>
        Budget per gift (AUD, optional)
        <input name="budget" value={values.budget} inputmode="decimal" placeholder="50" autofocus={props.autofocus} />
        {errors.budget && <span class="error">{errors.budget}</span>}
      </label>
      <label>
        Swap date (optional)
        <input type="date" name="swapDate" value={values.swapDate} />
        {errors.swapDate && <span class="error">{errors.swapDate}</span>}
      </label>
    </>
  )
}

function PartyDetailsFields(props: { values: PartyDetailsForm; errors: PartyDetailsErrors; email: EmailAddressHint }) {
  const { values, errors, email } = props
  return (
    <>
      <label>
        Party name
        <input name="name" value={values.name} maxlength={MAX_NAME_LENGTH} required autofocus />
        {errors.name && <span class="error">{errors.name}</span>}
      </label>
      <GiftDetailsFields values={values} errors={errors} />
      <label>
        Party email name (optional)
        <input
          name="emailName"
          value={values.emailName}
          maxlength={MAX_EMAIL_NAME_LENGTH}
          placeholder="family-christmas"
          autocapitalize="none"
          spellcheck={false}
          aria-describedby="email-address-hint"
        />
        {errors.emailName && <span class="error">{errors.emailName}</span>}
        <span class="muted" id="email-address-hint">
          Invites and draw emails come from{' '}
          <strong class="email-address">
            <span id="email-local" data-reserved={JSON.stringify([...email.reserved])}>
              {emailNameFor(values, email.reserved)}
            </span>
            @{email.domain}
          </strong>
          . Leave it blank to make one from the party name.
        </span>
      </label>
      <script nonce={email.nonce} dangerouslySetInnerHTML={{ __html: EMAIL_ADDRESS_SCRIPT }} />
    </>
  )
}

export const EMPTY_PARTY_FORM: PartyDetailsForm = { name: '', budget: '', swapDate: '', emailName: '' }

export function NewPartyPage(props: { values: PartyDetailsForm; errors?: PartyDetailsErrors; email: EmailAddressHint }) {
  return (
    <Layout title="New party">
      <p>
        <a href="/">← My parties</a>
      </p>
      <h1>New party</h1>
      <form method="post" action="/parties">
        <PartyDetailsFields values={props.values} errors={props.errors ?? {}} email={props.email} />
        <button class="primary" type="submit">
          Create party
        </button>
      </form>
    </Layout>
  )
}

/**
 * Before the draw, every detail. Once drawn (`drawn`), only the budget and swap date: the name and
 * the address party emails come from stay as the draw email had them.
 */
export function EditPartyPage(
  props: { partyId: string; values: PartyDetailsForm; errors?: PartyDetailsErrors } & ({ drawn: true } | { drawn?: false; email: EmailAddressHint }),
) {
  const errors = props.errors ?? {}
  return (
    <Layout title="Edit party">
      <p>
        <a href={`/parties/${props.partyId}`}>← Back to the party</a>
      </p>
      <h1>Edit party</h1>
      {props.drawn && (
        <p class="muted">
          Names have been drawn, so only the budget and the swap date can change. Everyone sees the new ones on their page
          straight away; nobody is emailed about it.
        </p>
      )}
      <form method="post" action={`/parties/${props.partyId}`}>
        {props.drawn ? (
          <GiftDetailsFields values={props.values} errors={errors} autofocus />
        ) : (
          <PartyDetailsFields values={props.values} errors={errors} email={props.email} />
        )}
        <button class="primary" type="submit">
          Save
        </button>
      </form>
      <p class="muted">
        To change what the invite and draw emails say, see <a href={`/parties/${props.partyId}/messages`}>party messages</a>.
      </p>
    </Layout>
  )
}

// ─── Party page ─────────────────────────────────────────────────────────────

/** `newShareLink` is set only on the response to generating one: it can't be shown again. */
export function PartyPage(props: { page: PartyPageData; newShareLink?: string }) {
  const { party, viewer, management } = props.page
  return (
    <Layout title={party.name}>
      <p>
        <a href="/">← My parties</a>
      </p>
      <h1>{party.name}</h1>
      <dl>
        <dt>Status</dt>
        <dd>{STATUS_LABELS[party.status]}</dd>
        <dt>Budget</dt>
        <dd>{party.budgetCents === null ? 'Not set' : formatBudget(party.budgetCents, party.currency)}</dd>
        <dt>Swap date</dt>
        <dd>{party.swapDate ? formatDate(party.swapDate) : 'Not set'}</dd>
        <dt>You're</dt>
        <dd>{roleText(viewer.role, viewer.status)}</dd>
      </dl>
      {viewer.status === 'pending' && <p class="muted">A host needs to approve you before you're in the draw.</p>}
      {viewer.status === 'approved' && <DrawStatus partyId={party.id} status={party.status} participates={viewer.participates} />}

      {management && (
        <>
          <p>
            <a class="button" href={`/parties/${party.id}/edit`}>
              {party.status === 'drawn' ? 'Change budget or swap date' : 'Edit details'}
            </a>
          </p>
          {party.status === 'open' && (
            <p>
              {/* The invites feature's page. */}
              <a class="button" href={`/parties/${party.id}/invites`}>
                Invite by email
              </a>
            </p>
          )}
          <p>
            <a class="button" href={`/parties/${party.id}/messages`}>
              Party messages
            </a>
          </p>
          <ShareLinkSection
            partyId={party.id}
            open={party.status === 'open'}
            enabled={management.shareLinkEnabled}
            newLink={props.newShareLink}
          />
          <PeopleSection partyId={party.id} status={party.status} viewerId={viewer.userId} members={management.members} />
          <DrawSection partyId={party.id} partyName={party.name} status={party.status} members={management.members} />
          <DeletePartyControl party={{ id: party.id, name: party.name, status: party.status, people: management.members.length }} />
        </>
      )}

      {party.status !== 'locked' && (
        <LeaveControl
          partyId={party.id}
          partyName={party.name}
          isOwner={viewer.role === 'owner'}
          isPending={viewer.status === 'pending'}
          isDrawn={party.status === 'drawn'}
        />
      )}
    </Layout>
  )
}

/**
 * "Leave this party", confirmed in a popover: no JavaScript, so nothing for a strict CSP to block.
 * Browsers without the Popover API get a link to the membership feature's confirmation page
 * instead (the CSS swaps them with `@supports selector(:popover-open)`). Both post to the same route.
 */
function LeaveControl(props: { partyId: string; partyName: string; isOwner: boolean; isPending: boolean; isDrawn: boolean }) {
  const url = `/parties/${props.partyId}/leave`
  const label = props.isPending ? 'Withdraw my request' : 'Leave this party'
  return (
    <>
      <p class="muted">
        <a class="without-popover" href={url}>
          {label}
        </a>
        <button type="button" class="link with-popover" popovertarget="leave-dialog">
          {label}
        </button>
      </p>
      <dialog id="leave-dialog" popover="auto" aria-labelledby="leave-dialog-title">
        <h2 id="leave-dialog-title">{props.isPending ? `Withdraw your request to join ${props.partyName}?` : `Leave ${props.partyName}?`}</h2>
        {!props.isPending &&
          (props.isDrawn ? (
            <p>
              Names have been drawn: whoever was buying for you will buy for your recipient instead. If that would leave only 2 people in
              the draw, the draw is cancelled.{props.isOwner && " You'll stop being a host, too."}
            </p>
          ) : (
            <p>You won't be in the draw.{props.isOwner && " You'll stop being a host, too."}</p>
          ))}
        <p class="muted">To come back later, you'll need a host to add you again.</p>
        <form method="post" action={url}>
          <button class="primary" type="submit">
            {props.isPending ? 'Withdraw my request' : 'Leave the party'}
          </button>
        </form>
        <button type="button" popovertarget="leave-dialog" popovertargetaction="hide">
          {props.isPending ? 'Keep my request' : 'Stay in the party'}
        </button>
      </dialog>
    </>
  )
}

// ─── Deleting the party ─────────────────────────────────────────────────────

/** What the confirmation needs: `people` counts everyone still in it, pending included. */
export type PartyToDelete = { id: string; name: string; status: PartyStatus; people: number }

/**
 * "Delete this party", for hosts, confirmed in a popover by typing DELETE (like deleting an
 * account). Browsers without the Popover API get a link to the confirmation page instead.
 */
function DeletePartyControl(props: { party: PartyToDelete }) {
  return (
    <section>
      <h2>Delete the party</h2>
      <p>
        <a class="without-popover" href={`/parties/${props.party.id}/delete`}>
          Delete this party
        </a>
        <button type="button" class="link with-popover" popovertarget="delete-party-dialog">
          Delete this party
        </button>
      </p>
      <dialog id="delete-party-dialog" popover="auto" aria-labelledby="delete-party-dialog-title">
        <h2 id="delete-party-dialog-title">Delete {props.party.name}?</h2>
        <DeletePartyDetails party={props.party} />
        <DeletePartyForm partyId={props.party.id} />
        <button type="button" popovertarget="delete-party-dialog" popovertargetaction="hide">
          Keep the party
        </button>
      </dialog>
    </section>
  )
}

function DeletePartyDetails(props: { party: PartyToDelete }) {
  const { people, status } = props.party
  return (
    <>
      <p>
        It's deleted for everyone in it ({people === 1 ? 'just you' : `${people} people`}), with its invites, share link and party
        messages. This can't be undone.
      </p>
      {status === 'drawn' && <p>Names have been drawn: nobody will be able to see who they're buying for any more.</p>}
      <p class="muted">Nobody is told, so let everyone know yourself.</p>
    </>
  )
}

function DeletePartyForm(props: { partyId: string; error?: string }) {
  return (
    <form method="post" action={`/parties/${props.partyId}/delete`}>
      <label>
        Type DELETE to confirm
        <input name="confirm" required pattern="DELETE" autocomplete="off" autocapitalize="characters" spellcheck={false} />
        {props.error && <span class="error">{props.error}</span>}
      </label>
      <button class="primary" type="submit">
        Delete the party
      </button>
    </form>
  )
}

/** The confirmation as a page: for browsers without popovers, and to show a mistyped DELETE. */
export function DeletePartyPage(props: { party: PartyToDelete; error?: string }) {
  const back = `/parties/${props.party.id}`
  return (
    <Layout title={`Delete ${props.party.name}`}>
      <p>
        <a href={back}>← {props.party.name}</a>
      </p>
      <h1>Delete {props.party.name}?</h1>
      <DeletePartyDetails party={props.party} />
      <DeletePartyForm partyId={props.party.id} error={props.error} />
      <p>
        <a href={back}>Keep the party</a>
      </p>
    </Layout>
  )
}

type Member = NonNullable<PartyPageData['management']>['members'][number]

/** What everyone in the party sees about the draw; the recipient itself is on the draw feature's page. */
function DrawStatus(props: { partyId: string; status: PartyStatus; participates: boolean }) {
  if (props.status === 'locked') return <p class="muted">The hosts have locked the party, ready to draw names.</p>
  if (props.status !== 'drawn') return null
  if (!props.participates) return <p class="muted">Names have been drawn. You're not in the draw for this party.</p>
  return (
    <p>
      {/* The draw feature's page: a separate step, so opening the party doesn't show the name to anyone nearby. */}
      <a class="button primary" href={`/parties/${props.partyId}/recipient`}>
        See who you're buying for
      </a>
    </p>
  )
}

/**
 * Hosts' controls for the lock and the draw, posting to the draw feature's routes. Locking needs
 * nobody waiting; drawing needs a locked party with at least MIN_DRAW_PARTICIPANTS in the draw, and
 * is confirmed in a popover (or, without the Popover API, on the draw feature's confirmation page).
 */
function DrawSection(props: { partyId: string; partyName: string; status: PartyStatus; members: Member[] }) {
  const base = `/parties/${props.partyId}`
  const pending = props.members.filter((m) => m.status === 'pending').length
  const inDraw = props.members.filter((m) => m.status === 'approved' && m.participates).length

  if (props.status === 'drawn') {
    return (
      <section>
        <h2>The draw</h2>
        <p class="muted">Names have been drawn, and everyone in the draw got an email. Nobody can see who drew whom, not even hosts.</p>
      </section>
    )
  }

  if (props.status === 'open') {
    return (
      <section>
        <h2>The draw</h2>
        <p class="muted">
          When everyone's in, lock the party: nobody can then join, leave or change who's in the draw. You can unlock it again until
          names are drawn.
        </p>
        <p>
          {/* The draw feature's page. */}
          <a class="button" href={`${base}/exclusions`}>
            Who can't draw whom
          </a>
        </p>
        {pending > 0 ? (
          <p class="muted">Approve or decline everyone waiting to join first.</p>
        ) : (
          <form method="post" action={`${base}/lock`}>
            <button type="submit">Lock the party</button>
          </form>
        )}
      </section>
    )
  }

  return (
    <section>
      <h2>The draw</h2>
      {inDraw >= MIN_DRAW_PARTICIPANTS ? (
        <>
          <p class="muted">
            {inDraw} people are in the draw. Drawing emails each of them; they log in to see who they're buying for.
          </p>
          <p>
            <a class="button primary without-popover" href={`${base}/draw`}>
              Draw names
            </a>
            <button type="button" class="primary with-popover" popovertarget="draw-dialog">
              Draw names
            </button>
          </p>
          <dialog id="draw-dialog" popover="auto" aria-labelledby="draw-dialog-title">
            <h2 id="draw-dialog-title">Draw names for {props.partyName}?</h2>
            <p>
              {inDraw} people get an email. <strong>This can't be undone</strong>, and nobody, not even the hosts, can see who drew whom.
            </p>
            <form method="post" action={`${base}/draw`}>
              <button class="primary" type="submit">
                Draw names
              </button>
            </form>
            <button type="button" popovertarget="draw-dialog" popovertargetaction="hide">
              Not yet
            </button>
          </dialog>
        </>
      ) : (
        <p class="muted">
          At least {MIN_DRAW_PARTICIPANTS} people need to be in the draw; there are {inDraw}. Unlock the party to add people.
        </p>
      )}
      <p class="muted">
        <a href={`${base}/exclusions`}>Who can't draw whom</a> (unlock the party to change it)
      </p>
      <form method="post" action={`${base}/unlock`}>
        <button type="submit">Unlock the party</button>
      </form>
    </section>
  )
}

/**
 * Owners' list of who's joined, with the actions for each person. The forms post to the
 * membership feature's routes. Approving, removing and the draw toggle need an open party;
 * co-host changes are allowed at any time. After the draw, a guest can still be removed (the Santa
 * takes over), confirmed on the membership feature's page first because it changes the draw.
 */
function PeopleSection(props: { partyId: string; status: PartyStatus; viewerId: string; members: Member[] }) {
  const open = props.status === 'open'
  const pending = props.members.filter((m) => m.status === 'pending')
  const approved = props.members.filter((m) => m.status === 'approved')
  const inDraw = approved.filter((m) => m.participates).length
  const base = (m: Member) => `/parties/${props.partyId}/members/${m.userId}`

  const action = (m: Member, path: string, label: string, field?: [string, string]) => (
    <form method="post" action={`${base(m)}/${path}`} class="inline">
      {field && <input type="hidden" name={field[0]} value={field[1]} />}
      <button type="submit">{label}</button>
    </form>
  )
  // In a menu: the same forms, without the inline-button look.
  const menuAction = (m: Member, path: string, label: string, field?: [string, string]) => (
    <form method="post" action={`${base(m)}/${path}`}>
      {field && <input type="hidden" name={field[0]} value={field[1]} />}
      <button type="submit">{label}</button>
    </form>
  )

  return (
    <section>
      {pending.length > 0 && (
        <>
          <h2>Waiting for approval ({pending.length})</h2>
          <ul class="people">
            {pending.map((m) => (
              <li>
                <span>{m.name}</span>
                {open && (
                  <span class="actions">
                    {action(m, 'approve', 'Approve')}
                    {action(m, 'remove', 'Decline')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <h2>
        People ({approved.length}) <span class="muted">· {inDraw} in the draw</span>
      </h2>
      <ul class="people">
        {approved.map((m) => (
          <li>
            <span>
              {m.name}
              {m.userId === props.viewerId && ' (you)'}{' '}
              <span class="muted">
                · {ROLE_LABELS[m.role]}
                {!m.participates && ' · not in the draw'}
              </span>
            </span>
            <Menu id={`member-menu-${m.userId}`} label="⋯" title={`Actions for ${m.name}`}>
              {m.role === 'guest' ? menuAction(m, 'co-host', 'Make host', ['coHost', '1']) : menuAction(m, 'co-host', 'Make guest', ['coHost', '0'])}
              {open &&
                (m.participates
                  ? menuAction(m, 'participates', 'Leave out of draw', ['participates', '0'])
                  : menuAction(m, 'participates', 'Put in draw', ['participates', '1']))}
              {open && m.role === 'guest' && menuAction(m, 'remove', 'Remove')}
              {/* A drawn party: confirmed on its own page first, as it changes the draw. */}
              {props.status === 'drawn' && m.role === 'guest' && <a href={`${base(m)}/remove`}>Remove…</a>}
            </Menu>
          </li>
        ))}
      </ul>
      {props.status === 'locked' && <p class="muted">The party is locked, so who's in it and who's in the draw can't change.</p>}
      {props.status === 'drawn' && (
        <p class="muted">Names have been drawn. If you remove a guest, whoever was buying for them takes over their recipient.</p>
      )}
    </section>
  )
}

function ShareLinkSection(props: { partyId: string; open: boolean; enabled: boolean; newLink?: string }) {
  const action = `/parties/${props.partyId}/share-link`
  return (
    <section>
      <h2>Share link</h2>
      {props.newLink ? (
        <>
          <p>Post this link in your group chat. Anyone who opens it can ask to join, and you approve them.</p>
          <input class="share-link" value={props.newLink} readonly aria-label="Share link" />
          <p class="muted">
            <strong>Copy it now:</strong> for security we only keep a fingerprint of it, so it can't be shown again. If you lose
            it, make a new one.
          </p>
        </>
      ) : props.enabled ? (
        <p class="muted">The share link is on. For security it can't be shown again; make a new one if you need it.</p>
      ) : (
        <p class="muted">The share link is off.</p>
      )}

      {props.open ? (
        <form method="post" action={action}>
          <button type="submit">{props.enabled || props.newLink ? 'Make a new link (turns off the old one)' : 'Create a share link'}</button>
        </form>
      ) : (
        <p class="muted">The party is locked, so nobody new can join.</p>
      )}
      {(props.enabled || props.newLink) && (
        <form method="post" action={`${action}/disable`}>
          <button type="submit">Turn off the share link</button>
        </form>
      )}
    </section>
  )
}
