import { describe, expect, it } from 'vitest'
import { MAX_NAME_LENGTH, readCode, readName } from './code-form'

describe('readCode', () => {
  it.each([
    ['493817', '493817'],
    [' 493817 ', '493817'],
    ['493 817', '493817'],
    ['493-817', '493817'],
    ['４９３８１７', '493817'], // full-width digits
  ])('reads %j as %j', (typed, code) => {
    expect(readCode(typed)).toBe(code)
  })

  it('leaves anything else for the 6-digit check to refuse', () => {
    expect(readCode('49381x')).toBe('49381x')
  })
})

describe('readName', () => {
  it('puts the name on one line and collapses whitespace', () => {
    expect(readName('  Ann \r\n Bcc: x\t Lee  ')).toBe('Ann Bcc: x Lee')
    expect(readName('Ann\0Lee')).toBe('Ann Lee')
  })

  it(`keeps at most ${MAX_NAME_LENGTH} characters, without splitting an emoji`, () => {
    expect(readName('a'.repeat(59) + '🎅🎅')).toBe('a'.repeat(59) + '🎅')
    expect(readName('a'.repeat(200))).toHaveLength(MAX_NAME_LENGTH)
  })

  it('leaves ordinary names alone', () => {
    expect(readName('Zoë O’Brien-Smith')).toBe('Zoë O’Brien-Smith')
  })
})
