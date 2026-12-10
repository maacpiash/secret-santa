// The sign-up hook cleans every new account's name, however the account was made (a code
// sign-up's name is cleaned by the form too; Google's comes straight from Google).
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { sessionCookie, testDb } from '../../../tests/fixtures'
import { user } from '../data/auth-schema'

describe('sign-up hook', () => {
  const db = testDb()
  const nameOf = async (email: string) => (await db.select({ name: user.name }).from(user).where(eq(user.email, email)).get())?.name

  it('puts the name on one line, without bidi overrides, at most 60 characters', async () => {
    const email = `name-${crypto.randomUUID()}@example.test`
    await sessionCookie(email, ` Ann\r\nLee\u202E ${'x'.repeat(100)}`)
    expect(await nameOf(email)).toBe(`Ann Lee ${'x'.repeat(52)}`)
  })

  it('falls back to the start of the address when nothing is left of the name', async () => {
    const local = `blank-${crypto.randomUUID()}`
    await sessionCookie(`${local}@example.test`, '\u202E \n')
    expect(await nameOf(`${local}@example.test`)).toBe(local)
  })
})
