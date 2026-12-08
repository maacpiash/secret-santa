/**
 * True when a database error carries `code`: a trigger's RAISE message (e.g. 'last_owner') or
 * constraint text. Drizzle wraps D1's error, so this walks the `cause` chain.
 */
export function hasDbErrorCode(err: unknown, code: string): boolean {
  for (let e: unknown = err; e instanceof Error; e = e.cause) if (e.message.includes(code)) return true
  return false
}
