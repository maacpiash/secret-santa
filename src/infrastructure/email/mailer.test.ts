import { describe, expect, it, vi } from 'vitest'
import { consoleMailer, createMailer, defaultLocalPart, emails, sendAfterResponse, sendingDomain, type MailerEnv } from '.'

function fakeBinding(fail?: Error & { code?: string }) {
  const calls: unknown[] = []
  const binding = {
    async send(message: unknown) {
      calls.push(message)
      if (fail) throw fail
      return { messageId: 'm1' }
    },
  } as unknown as SendEmail
  return { binding, calls }
}

const env = (binding: SendEmail, transport: string): MailerEnv => ({
  EMAIL: binding,
  EMAIL_TRANSPORT: transport,
  EMAIL_FROM: 'santa@santa.example.test',
  EMAIL_FROM_NAME: 'Secret Santa',
})

describe('createMailer', () => {
  it('prints in local dev', () => {
    expect(createMailer(env(fakeBinding().binding, 'console'))).toBe(consoleMailer)
  })

  it('sends through the binding from the configured sender otherwise', async () => {
    const { binding, calls } = fakeBinding()
    await createMailer(env(binding, 'cloudflare')).send({ kind: 'code', to: 'ann@example.test', subject: 'Hi', text: 'Hello' })
    expect(calls).toEqual([
      { from: { email: 'santa@santa.example.test', name: 'Secret Santa' }, to: 'ann@example.test', subject: 'Hi', text: 'Hello', html: undefined },
    ])
  })

  it('keeps Email Sending error codes', async () => {
    const err = Object.assign(new Error('suppressed'), { code: 'E_RECIPIENT_SUPPRESSED' })
    const mailer = createMailer(env(fakeBinding(err).binding, 'cloudflare'))
    await expect(mailer.send({ kind: 'code', to: 'x@example.test', subject: 's', text: 't' })).rejects.toThrow('(E_RECIPIENT_SUPPRESSED)')
  })
})

describe('per-email sender', () => {
  it('sends from <localPart>@<sending domain> when an email has its own sender', async () => {
    const { binding, calls } = fakeBinding()
    await createMailer(env(binding, 'cloudflare')).send({
      kind: 'invite',
      to: 'ann@example.test',
      subject: 'Hi',
      text: 'Hello',
      from: { localPart: 'sydgang', name: 'Syd Gang' },
    })
    expect(calls[0]).toMatchObject({ from: { email: 'sydgang@santa.example.test', name: 'Syd Gang' } })
  })

  it('reads the domain and default local part from EMAIL_FROM', () => {
    expect(sendingDomain({ EMAIL_FROM: 'santa@santa.example.test' })).toBe('santa.example.test')
    expect(defaultLocalPart({ EMAIL_FROM: 'santa@santa.example.test' })).toBe('santa')
  })
})

describe('email templates', () => {
  it('escape user-typed names in the HTML part', () => {
    const email = emails.partyInvite('ann@example.test', {
      inviterName: '<b>Bob</b>',
      partyName: 'Tom & Jerry\'s "party" <script>alert(1)</script>',
      url: 'https://santa.example.test/i/abc?x=1&y=2',
      expires: 'Tue 22 December 2026',
      coHost: false,
    })
    expect(email.html).not.toContain('<script>')
    expect(email.html).not.toContain('<b>Bob</b>')
    expect(email.html).toContain('Tom &amp; Jerry&#39;s &quot;party&quot; &lt;script&gt;')
    expect(email.html).toContain('href="https://santa.example.test/i/abc?x=1&amp;y=2"')
    expect(email.text).toContain('Tom & Jerry\'s "party"') // the text part stays as typed
  })

  it('keep the login code email free of links', () => {
    const email = emails.code('ann@example.test', '123456')
    expect(email.html).toContain('123456')
    expect(email.html).not.toContain('href')
    expect(email.text).not.toContain('http')
  })
})

describe('sendAfterResponse', () => {
  it('sends after the response, and logs a failure by kind, never with the code', async () => {
    const pending: Promise<unknown>[] = []
    const failing = { send: async () => Promise.reject(new Error('Email Sending failed (E_RATE_LIMIT_EXCEEDED)')) }
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await sendAfterResponse(failing, { waitUntil: (p) => pending.push(p) }).send(emails.code('ann@example.test', '493817'))
      expect(pending).toHaveLength(1)
      await Promise.all(pending)
      expect(errors).toHaveBeenCalledOnce()
      const logged = JSON.stringify(errors.mock.calls[0], (_, v) => (v instanceof Error ? v.message : v))
      expect(logged).toContain('code')
      expect(logged).not.toContain('493817')
      expect(logged).not.toContain('ann@example.test')
    } finally {
      errors.mockRestore()
    }
  })
})
