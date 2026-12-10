import { describe, expect, it } from 'vitest'
import { cryptoRandomInt } from './random'

describe('cryptoRandomInt', () => {
  it('stays in range and reaches every value', () => {
    const seen = new Set<number>()
    for (let i = 0; i < 2000; i++) {
      const n = cryptoRandomInt(7)
      expect(Number.isInteger(n) && n >= 0 && n < 7).toBe(true)
      seen.add(n)
    }
    expect(seen.size).toBe(7)
  })

  it('returns 0 when there is only one choice', () => {
    expect(cryptoRandomInt(1)).toBe(0)
  })

  it.each([0, -1, 1.5, Number.NaN, 2 ** 32 + 1])('refuses %s', (max) => {
    expect(() => cryptoRandomInt(max)).toThrow(RangeError)
  })
})
