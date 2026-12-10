// What people type into the sign-up code form, made comparable before it reaches Better Auth.

export const MAX_NAME_LENGTH = 60

/**
 * The 6-digit code as typed or pasted: full-width digits (from some phone keyboards) become ASCII,
 * and spaces and hyphens ("493 817", "493-817") are dropped. Anything else is left for the
 * 6-digit check to refuse.
 */
export const readCode = (value: string) => value.normalize('NFKC').replace(/[\s-]/g, '')

/**
 * The person's name, on one line: control characters, line breaks and runs of whitespace become
 * one space, so a crafted form can't put a line break into the invite emails' subject, and names
 * look the same everywhere. Cut to MAX_NAME_LENGTH characters (not UTF-16 units, so an emoji
 * isn't split).
 */
export const readName = (value: string) =>
  [...value.replace(/[\p{Cc}\p{Z}\s]+/gu, ' ').trim()].slice(0, MAX_NAME_LENGTH).join('').trim()
