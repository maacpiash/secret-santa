// The draw itself, as a pure rule: shuffle everyone, then each person gives to the next in the
// shuffled order and the last gives to the first. That makes one single loop, so nobody ever
// draws themselves and nobody is in a closed pair or triangle that would give the game away.
// The random source is injected: the CSPRNG in production (infrastructure/security/random.ts),
// a scripted one in tests.

/** A uniformly random whole number in [0, maxExclusive). */
export type RandomInt = (maxExclusive: number) => number

/** Fisher–Yates: every ordering equally likely, given a uniform `randomInt`. Doesn't touch `items`. */
export function shuffle<T>(items: readonly T[], randomInt: RandomInt): T[] {
  const order = [...items]
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

export type Pair<T> = { giver: T; recipient: T }

/**
 * One gift loop through everyone. Each of the (n-1)! possible loops is equally likely: a uniform
 * shuffle gives each loop n times, once per starting point.
 */
export function drawLoop<T>(people: readonly T[], randomInt: RandomInt): Pair<T>[] {
  if (people.length < 2) throw new RangeError('A draw needs at least 2 people')
  if (new Set(people).size !== people.length) throw new RangeError('Everyone in a draw must be different')
  const order = shuffle(people, randomInt)
  return order.map((giver, i) => ({ giver, recipient: order[(i + 1) % order.length] }))
}
