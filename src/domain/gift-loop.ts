// Pure rules about a gift loop (each person gives to the next, the last to the first): exclusions.

/** May `giver` buy for `recipient`? */
export type Allowed<T> = (giver: T, recipient: T) => boolean

/** A pair's key whichever way round: exclusions are stored smaller id first. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

/** Allowed unless the pair is excluded (both ways). */
export function notExcluded(excluded: Iterable<{ userA: string; userB: string }>): Allowed<string> {
  const keys = new Set([...excluded].map((e) => pairKey(e.userA, e.userB)))
  return (giver, recipient) => !keys.has(pairKey(giver, recipient))
}
