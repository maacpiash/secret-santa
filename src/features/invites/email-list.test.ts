import { describe, expect, it } from 'vitest'
import { parseEmailList } from './email-list'

describe('parseEmailList', () => {
  it('splits, lowercases and de-duplicates', () => {
    expect(parseEmailList(' Ann@Example.com\nbob@example.com, ann@example.com;  <cat@example.com>\n\n')).toEqual({
      emails: ['ann@example.com', 'bob@example.com', 'cat@example.com'],
      invalid: [],
      tooMany: false,
    })
  })

  it('reports what doesn’t look like an address', () => {
    expect(parseEmailList('ann@example.com\nbob\nfoo@bar').invalid).toEqual(['bob', 'foo@bar'])
  })

  it('flags more than 50 addresses', () => {
    const many = Array.from({ length: 51 }, (_, i) => `p${i}@example.com`).join('\n')
    expect(parseEmailList(many).tooMany).toBe(true)
  })
})
