import { describe, expect, it } from 'vitest'
import { notExcluded, pairKey } from './gift-loop'

describe('notExcluded', () => {
  it('refuses an excluded pair both ways, and nothing else', () => {
    const allowed = notExcluded([{ userA: 'ann', userB: 'ben' }])
    expect(allowed('ann', 'ben')).toBe(false)
    expect(allowed('ben', 'ann')).toBe(false)
    expect(allowed('ann', 'cat')).toBe(true)
    expect(pairKey('ben', 'ann')).toBe(pairKey('ann', 'ben'))
  })
})
