import { describe, expect, it } from 'vitest'
import { safeNext } from './http'

describe('safeNext', () => {
  it('keeps same-site paths, with their query and fragment', () => {
    expect(safeNext('/parties/abc')).toBe('/parties/abc')
    expect(safeNext('/parties/abc/invites?sent=2#top')).toBe('/parties/abc/invites?sent=2#top')
  })

  it.each([
    ['protocol-relative', '//evil.test'],
    ['backslash', '/\\evil.test'],
    ['tab, which browsers drop', '/\t/evil.test'],
    ['newline, which browsers drop', '/\n/evil.test'],
    ['carriage return', '/\r/evil.test'],
    ['backslash and tab', '/\\\tevil.test'],
    ['absolute URL', 'https://evil.test/'],
    ['javascript: URL', 'javascript:alert(1)'],
  ])('refuses a %s redirect', (_, next) => {
    expect(safeNext(next)).toBe('/')
  })

  it('falls back for anything that is not a string', () => {
    expect(safeNext(undefined)).toBe('/')
    expect(safeNext(['/parties'], '')).toBe('')
  })

  it('returns what a browser would open, so the check and the redirect agree', () => {
    expect(safeNext('/p/tok en')).toBe('/p/tok%20en')
    expect(safeNext('/a/../parties')).toBe('/parties')
  })
})
