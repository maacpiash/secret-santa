import { describe, expect, it } from 'vitest'
import { cryptoRandomInt } from '../../infrastructure/security/random'
import { drawLoop, shuffle, type Pair } from './shuffle'

const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`)

/** Follows the gifts from the first giver: one loop means we visit everyone before coming back. */
function loopLength(pairs: Pair<string>[]): number {
  const next = new Map(pairs.map((p) => [p.giver, p.recipient]))
  let at = pairs[0].giver
  let steps = 0
  do {
    at = next.get(at)!
    steps++
  } while (at !== pairs[0].giver && steps <= pairs.length)
  return steps
}

describe('shuffle', () => {
  it('returns the same items in some order, leaving the input alone', () => {
    const input = people(10)
    const out = shuffle(input, cryptoRandomInt)
    expect([...out].sort()).toEqual([...input].sort())
    expect(input).toEqual(people(10))
  })

  it('asks for a position in the unshuffled part each time (Fisher–Yates)', () => {
    const asked: number[] = []
    shuffle(people(5), (max) => (asked.push(max), 0))
    expect(asked).toEqual([5, 4, 3, 2])
  })
})

describe('drawLoop', () => {
  it.each([2, 3, 4, 5, 10, 31])('with %i people: everyone gives once and receives once, in one loop, never to themselves', (n) => {
    for (let run = 0; run < 200; run++) {
      const pairs = drawLoop(people(n), cryptoRandomInt)
      expect(pairs).toHaveLength(n)
      expect(new Set(pairs.map((p) => p.giver)).size).toBe(n)
      expect(new Set(pairs.map((p) => p.recipient)).size).toBe(n)
      expect(pairs.every((p) => p.giver !== p.recipient)).toBe(true)
      expect(loopLength(pairs)).toBe(n)
    }
  })

  it('makes each possible loop about equally often', () => {
    // 4 people have 3! = 6 possible loops; 6000 draws should give each about 1000.
    const counts = new Map<string, number>()
    for (let run = 0; run < 6000; run++) {
      const pairs = drawLoop(people(4), cryptoRandomInt)
      const key = pairs
        .map((p) => `${p.giver}>${p.recipient}`)
        .sort()
        .join(',')
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    expect(counts.size).toBe(6)
    for (const count of counts.values()) expect(count).toBeGreaterThan(800) // > 6 standard deviations below 1000
  })

  it('refuses fewer than 2 people, or the same person twice', () => {
    expect(() => drawLoop(['a'], cryptoRandomInt)).toThrow(RangeError)
    expect(() => drawLoop(['a', 'a', 'b'], cryptoRandomInt)).toThrow(RangeError)
  })
})
