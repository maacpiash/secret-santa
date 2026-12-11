import { raw } from 'hono/html'
import { EXAMPLE_RECIPIENT_NAME, isEmailKind, MESSAGE_SLUGS, placeholdersFor, PLACEHOLDERS } from '../../domain/party-messages'
import type { PartyMessageKind, PartyStatus } from '../../domain/types'
import { Layout } from '../../presentation/views/layout'
import type { PartyMessagesPage } from './get-party-messages'
import type { MessageFormErrors } from './message-form'
import type { MessageEditorData } from './preview-party-message'

// ─── Words ──────────────────────────────────────────────────────────────────

const TITLES: Record<PartyMessageKind, string> = {
  invite_email: 'Invite email',
  draw_email: 'Draw email',
  reveal_page: 'Note on the reveal page',
}

const ABOUT: Record<PartyMessageKind, string> = {
  invite_email: 'Goes to everyone you invite by email.',
  draw_email: "Goes to everyone in the draw when you draw names. It never says who they're buying for: they log in to see.",
  reveal_page: 'Shown under who someone is buying for, to them only.',
}

/** What the app adds around the hosts' words, which they can't change. */
const FRAME: Record<PartyMessageKind, string> = {
  invite_email:
    "The app adds the invite's link, under the button, and says who the invite is for and until when. A co-host invite says it's for a co-host.",
  draw_email: "The app adds the link to the page that shows who they're buying for, under the button.",
  reveal_page: "The page itself says who they're buying for, the budget and the swap date.",
}

const LOCKED_BECAUSE: Record<PartyMessageKind, Partial<Record<PartyStatus, string>>> = {
  invite_email: { locked: 'Invites only go out while the party is open.', drawn: 'Names have been drawn, so no more invites go out.' },
  draw_email: { drawn: 'Names have been drawn, and this email has gone out.' },
  reveal_page: {},
}

const formatSaved = (at: Date) =>
  new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Sydney' }).format(at)

const editorUrl = (partyId: string, kind: PartyMessageKind) => `/parties/${partyId}/messages/${MESSAGE_SLUGS[kind]}`

// ─── The list: /parties/:id/messages ────────────────────────────────────────

export function PartyMessagesListPage({ data }: { data: PartyMessagesPage }) {
  const { party, messages } = data
  return (
    <Layout title={`${party.name}: messages`}>
      <p>
        <a href={`/parties/${party.id}`}>← Back to the party</a>
      </p>
      <h1>Party messages</h1>
      <p class="muted">Write your party's emails, and a note for the reveal page, in your own words. The app adds the links.</p>
      <ul class="cards">
        {messages.map((m) => (
          <li>
            <a href={editorUrl(party.id, m.kind)}>
              <strong>{TITLES[m.kind]}</strong>
              <span class="muted">
                {m.custom
                  ? `Your own words${m.updatedAt ? `, saved ${formatSaved(m.updatedAt)}` : ''}${m.updatedByName ? ` by ${m.updatedByName}` : ''}`
                  : m.kind === 'reveal_page'
                    ? 'None yet'
                    : 'The default'}
                {!m.editable && " · can't change now"}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Layout>
  )
}

// ─── The editor: /parties/:id/messages/:slug ────────────────────────────────

/** What the form shows: the body as editor HTML (chips for placeholders) and as plain text for the no-JS box. */
export type MessageEditorForm = { subject: string; buttonLabel: string; editorHtml: string; bodyText: string }

export const MESSAGE_NOTICES = {
  saved: "Saved. It's used from now on.",
  reset: 'Back to the default.',
} as const
export type MessageNotice = keyof typeof MESSAGE_NOTICES

export function MessageEditorPage(props: {
  data: MessageEditorData
  form: MessageEditorForm
  errors?: MessageFormErrors
  /** A saved notice, or that a test went. */
  notice?: string
  /** Why a test didn't go. */
  problem?: string
  /** Sent by Preview without JavaScript: the preview goes under the form (with it, in a dialog). */
  previewed: boolean
  /** This response's CSP nonce (editorCsp), for the editor's scripts. Null when the message can't change. */
  nonce: string | null
}) {
  const { data, form, nonce } = props
  const errors = props.errors ?? {}
  const { party, kind } = data
  const email = isEmailKind(kind)
  const url = editorUrl(party.id, kind)
  const placeholders = placeholdersFor(kind).map((name) => ({ name, label: PLACEHOLDERS[name].label }))
  const lockedBecause = LOCKED_BECAUSE[kind][party.status]

  const head = nonce && (
    <>
      {/* Trix adds a few <style> elements of its own, by this nonce. */}
      <meta name="trix-csp-nonce" content={nonce} />
      <script src="/vendor/trix/trix.umd.min.js" nonce={nonce} defer />
      <script src="/js/message-editor.js" nonce={nonce} defer />
    </>
  )

  return (
    <Layout title={`${party.name}: ${TITLES[kind]}`} head={head}>
      <p>
        <a href={`/parties/${party.id}/messages`}>← Party messages</a>
      </p>
      <h1>{TITLES[kind]}</h1>
      <p class="muted">
        {ABOUT[kind]} {FRAME[kind]}
      </p>
      {props.notice && <p role="status">{props.notice}</p>}
      {props.problem && <p class="error">{props.problem}</p>}

      {!data.editable ? (
        <p>{lockedBecause ?? "This message can't be changed now."}</p>
      ) : (
        <form method="post" action={url} enctype="multipart/form-data" class="message-form">
          {email && (
            <label>
              Subject
              <input name="subject" value={form.subject} required />
              {errors.subject && <span class="error">{errors.subject}</span>}
            </label>
          )}

          <div class="field">
            <label for="body-text" id="body-label">
              {email ? 'Message' : 'Note'}
            </label>
            {/* The editor script swaps the text box for the editor, which sends body_html instead. */}
            <div
              class="message-editor"
              data-editor-html={form.editorHtml}
              data-placeholders={JSON.stringify(placeholders)}
              data-placeholder={email ? 'Write your message…' : 'Write a note, or leave it empty…'}
            >
              <textarea id="body-text" name="body_text" rows={10}>
                {form.bodyText}
              </textarea>
              <p class="muted no-editor">
                This is plain text: a blank line starts a new paragraph. Saving it here keeps your words and drops any bold, lists or
                links. With JavaScript on, you get the full editor.
              </p>
            </div>
            {errors.body && <span class="error">{errors.body}</span>}
            <p class="muted placeholder-help">
              To fill in details, type these (in the editor, use Insert field, or type <code>{'{{'}</code> and pick one):{' '}
              {placeholders.map((p, i) => (
                <>
                  {i > 0 && ', '}
                  <code>{`{{${p.name}}}`}</code> ({p.label.toLowerCase()})
                </>
              ))}
              .
            </p>
          </div>

          {email && (
            <label>
              Button
              <input name="button_label" value={form.buttonLabel} required />
              {errors.buttonLabel && <span class="error">{errors.buttonLabel}</span>}
            </label>
          )}

          <EditorToolbar placeholders={placeholders} />

          <div class="actions">
            <button class="primary" type="submit" name="intent" value="save">
              Save
            </button>
            <button type="submit" name="intent" value="preview">
              Preview
            </button>
            {email && (
              <button type="submit" name="intent" value="test">
                Email me a test
              </button>
            )}
          </div>
        </form>
      )}

      {/* Read-only, the preview is the page. While it can change, Preview shows it: in a dialog with
          JavaScript (the editor script fills it in), here without. */}
      {(!data.editable || props.previewed) && <MessagePreviewSection data={data} />}
      {nonce && <PreviewDialog url={`${url}/preview`} />}

      {data.editable && data.custom && <ResetControl url={url} kind={kind} />}
    </Layout>
  )
}

/**
 * Trix's toolbar, our own: words instead of trix.css's icons (data: images, which the CSP blocks).
 * Bold, italics, links, a heading and lists: what the server keeps (sanitise.ts). Then the Insert field menu,
 * which the editor script runs. Inert in a <template> until that script puts it on the page; Trix
 * finds it by id.
 */
function EditorToolbar({ placeholders }: { placeholders: { name: string; label: string }[] }) {
  return (
    <template id="message-toolbar-template">
      <trix-toolbar id="message-toolbar">
        <div class="trix-button-row">
          <span class="trix-button-group">
            <button type="button" class="trix-button" data-trix-attribute="bold" data-trix-key="b" title="Bold">
              <strong>B</strong>
            </button>
            <button type="button" class="trix-button" data-trix-attribute="italic" data-trix-key="i" title="Italic">
              <em>I</em>
            </button>
            <button type="button" class="trix-button" data-trix-attribute="href" data-trix-action="link" data-trix-key="k" title="Link">
              Link
            </button>
          </span>
          <span class="trix-button-group">
            <button type="button" class="trix-button" data-trix-attribute="heading2" title="Heading">
              Heading
            </button>
            <button type="button" class="trix-button" data-trix-attribute="bullet" title="Bulleted list">
              • List
            </button>
            <button type="button" class="trix-button" data-trix-attribute="number" title="Numbered list">
              1. List
            </button>
          </span>
          <span class="trix-button-group field-menu">
            <button
              type="button"
              class="trix-button"
              id="field-menu-button"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-controls="field-menu"
            >
              Insert field ▾
            </button>
            <div id="field-menu" class="field-menu-list" role="menu" aria-labelledby="field-menu-button" hidden>
              {placeholders.map((p) => (
                <button type="button" role="menuitem" tabindex={-1} data-field={p.name}>
                  {p.label}
                </button>
              ))}
            </div>
          </span>
          <span class="trix-button-group">
            <button type="button" class="trix-button" data-trix-action="undo" data-trix-key="z" title="Undo">
              Undo
            </button>
            <button type="button" class="trix-button" data-trix-action="redo" data-trix-key="shift+z" title="Redo">
              Redo
            </button>
          </span>
        </div>
        <div class="trix-dialogs" data-trix-dialogs>
          <div class="trix-dialog trix-dialog--link" data-trix-dialog="href" data-trix-dialog-attribute="href">
            <div class="trix-dialog__link-fields">
              {/* Trix enables this only while the dialog is open, so a hidden empty `required` can't block saving. */}
              <input
                type="url"
                name="href"
                class="trix-input trix-input--dialog"
                placeholder="https://…"
                aria-label="Link address"
                required
                data-trix-input
                data-trix-validate-href
              />
              <div class="trix-button-group">
                <input type="button" class="trix-button trix-button--dialog" value="Link" data-trix-method="setAttribute" />
                <input type="button" class="trix-button trix-button--dialog" value="Unlink" data-trix-method="removeAttribute" />
              </div>
            </div>
          </div>
        </div>
      </trix-toolbar>
    </template>
  )
}

function MessagePreviewSection({ data }: { data: MessageEditorData }) {
  return (
    <section id="preview" aria-labelledby="preview-title">
      <h2 id="preview-title">Preview</h2>
      <MessagePreview data={data} />
    </section>
  )
}

/**
 * The editor script's Preview: a modal dialog it fills in with what the preview route sends
 * (MessagePreview, or MessagePreviewProblems). Only on pages that load that script.
 */
function PreviewDialog({ url }: { url: string }) {
  return (
    <dialog id="preview-dialog" class="preview-dialog" aria-labelledby="preview-dialog-title" data-preview-url={url}>
      <div class="preview-dialog-content">
        <div class="preview-dialog-header">
          <h2 id="preview-dialog-title">Preview</h2>
          <button type="button" class="small" data-close-dialog>
            Close
          </button>
        </div>
        <div class="preview-dialog-body" />
      </div>
    </dialog>
  )
}

/** What's wrong with a draft, in the Preview dialog. Saving it shows the same, by each field. */
export function MessagePreviewProblems({ errors }: { errors: MessageFormErrors }) {
  return (
    <>
      <p>It can't be previewed yet:</p>
      <ul class="error">
        {Object.values(errors).map((error) => (
          <li>{error}</li>
        ))}
      </ul>
    </>
  )
}

/** The message filled in with example values: under the form, or in the Preview dialog. */
export function MessagePreview({ data }: { data: MessageEditorData }) {
  const { kind, preview } = data
  const email = isEmailKind(kind)
  const example =
    kind === 'reveal_page'
      ? ` as the guest's, and "${EXAMPLE_RECIPIENT_NAME}" as their recipient's`
      : kind === 'invite_email'
        ? " as the inviter's"
        : " as the guest's"
  return (
    <>
      <p class="muted">With your name{example}.</p>
      <div class="message-preview">
        {email && (
          <p>
            <span class="muted">Subject:</span> <strong>{preview.subject}</strong>
          </p>
        )}
        {/* Cleaned when saved or sent here, values escaped since: see application/party-message.ts. */}
        {preview.html ? <div class="host-message">{raw(preview.html)}</div> : <p class="muted">Nothing: the page shows only who they're buying for.</p>}
        {email && (
          <p>
            <span class="button primary">{preview.buttonLabel}</span>
          </p>
        )}
      </div>
      {preview.emailText !== null && (
        <details>
          <summary>The whole email, as plain text</summary>
          <pre class="plain-text">{preview.emailText}</pre>
        </details>
      )}
    </>
  )
}

const RESET_EXPLAINED = 'Your wording goes, and the default is used from now on.'

/** Confirmed in a popover, or on its own page without the Popover API (see conventions.md). */
function ResetControl({ url, kind }: { url: string; kind: PartyMessageKind }) {
  return (
    <>
      <p>
        <a class="button without-popover" href={`${url}/reset`}>
          Go back to the default
        </a>
        <button type="button" class="with-popover" popovertarget="reset-dialog">
          Go back to the default
        </button>
      </p>
      <dialog id="reset-dialog" popover="auto" aria-labelledby="reset-dialog-title">
        <h2 id="reset-dialog-title">Go back to the default {TITLES[kind].toLowerCase()}?</h2>
        <p>{RESET_EXPLAINED}</p>
        <form method="post" action={`${url}/reset`}>
          <button class="primary" type="submit">
            Go back to the default
          </button>
        </form>
        <button type="button" popovertarget="reset-dialog" popovertargetaction="hide">
          Keep mine
        </button>
      </dialog>
    </>
  )
}

/** The confirmation page for browsers without the Popover API. */
export function ResetMessagePage({ partyId, kind }: { partyId: string; kind: PartyMessageKind }) {
  const url = editorUrl(partyId, kind)
  return (
    <Layout title={`Go back to the default ${TITLES[kind].toLowerCase()}`}>
      <p>
        <a href={url}>← {TITLES[kind]}</a>
      </p>
      <h1>Go back to the default {TITLES[kind].toLowerCase()}?</h1>
      <p>{RESET_EXPLAINED}</p>
      <form method="post" action={`${url}/reset`}>
        <button class="primary" type="submit">
          Go back to the default
        </button>
      </form>
    </Layout>
  )
}
