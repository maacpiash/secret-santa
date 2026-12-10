// Unbiased random integers from the platform's CSPRNG, for the draw. Never Math.random.

const RANGE = 2 ** 32

/**
 * A uniformly random integer in [0, maxExclusive), from crypto.getRandomValues. Rejection
 * sampling: values from the top, incomplete stretch of the 32-bit range are drawn again,
 * because taking them modulo `maxExclusive` would favour the smaller results.
 */
export function cryptoRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > RANGE) {
    throw new RangeError(`maxExclusive must be a whole number from 1 to 2^32, not ${maxExclusive}`)
  }
  const limit = RANGE - (RANGE % maxExclusive) // the largest multiple of maxExclusive that fits
  const buffer = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(buffer)
    if (buffer[0] < limit) return buffer[0] % maxExclusive
  }
}
