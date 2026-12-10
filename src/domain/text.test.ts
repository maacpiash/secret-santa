import { describe, expect, it } from 'vitest'
import { charCount, oneLine, personName } from './text'

describe('oneLine', () => {
  it('turns line breaks, tabs, control characters and odd spaces into one space', () => {
    expect(oneLine('  Ann \r\n Lee\t ')).toBe('Ann Lee')
    expect(oneLine('Ann\u0000Lee\u007fx')).toBe('Ann Lee x')
    expect(oneLine('Ann\u2028Lee\u00A0Smith')).toBe('Ann Lee Smith')
  })

  it('drops bidi overrides, which can make a name read as different text', () => {
    expect(oneLine('Ann\u202Eeel\u202C')).toBe('Anneel')
    expect(oneLine('\u2066Ann\u2069')).toBe('Ann')
  })

  it('normalises, so a name typed two ways is the same', () => {
    expect(oneLine('Zoe\u0308')).toBe('Zo\u00EB')
  })

  it('cuts to a number of characters without splitting an emoji, and keeps emoji sequences', () => {
    expect(oneLine('ab🎅🎅', 3)).toBe('ab🎅')
    expect(oneLine('👨\u200D👩\u200D👧 family')).toBe('👨\u200D👩\u200D👧 family')
  })
})

describe('charCount', () => {
  it('counts an emoji as one character', () => {
    expect(charCount('🎅🎅')).toBe(2)
  })
})

describe('personName', () => {
  it('leaves ordinary names alone', () => {
    expect(personName('Zoë O’Brien-Smith')).toBe('Zoë O’Brien-Smith')
  })
})
