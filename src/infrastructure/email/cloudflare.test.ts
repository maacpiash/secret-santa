// Header values sent to Cloudflare Email Sending: user-typed names must stay on one line.
import { describe, expect, it } from 'vitest'
import { cloudflareMailer, headerValue } from './cloudflare'

describe('headerValue', () => {
  it.each([
    ['CR LF', 'Ann\r\nBcc: everyone@example.test', 'Ann Bcc: everyone@example.test'],
    ['a bare LF', 'Office\nparty', 'Office party'],
    ['a bare CR', 'Office\rparty', 'Office party'],
    ['tabs and NUL', 'Office\t\0party', 'Office party'],
    ['Unicode line and paragraph separators', 'Office\u2028party\u2029!', 'Office party !'],
    ['NEL', 'Office\u0085party', 'Office party'],
  ])('puts %s on one line', (_, value, expected) => {
    expect(headerValue(value)).toBe(expected)
  })

  it('leaves ordinary names alone', () => {
    expect(headerValue('Zoë’s "Office" Party 🎅')).toBe('Zoë’s "Office" Party 🎅')
  })
})

describe('cloudflareMailer', () => {
  it('sends the subject and sender name on one line', async () => {
    const sent: { subject?: string; from?: { name: string } }[] = []
    const binding = { send: async (m: (typeof sent)[number]) => (sent.push(m), { messageId: 'm1' }) } as unknown as SendEmail
    const mailer = cloudflareMailer(binding, { email: 'noreply@santa.example.test', name: 'Secret Santa' }, 'santa.example.test')

    await mailer.send({
      kind: 'invite',
      to: 'ann@example.test',
      subject: 'Bob\r\nBcc: everyone@example.test invited you',
      text: 'Hello',
      from: { localPart: 'office', name: 'Office\r\nReply-To: evil@example.test' },
    })
    expect(sent[0].subject).toBe('Bob Bcc: everyone@example.test invited you')
    expect(sent[0].from?.name).toBe('Office Reply-To: evil@example.test')
  })
})
