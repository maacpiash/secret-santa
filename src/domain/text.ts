// Free text people type that other people see (their name, a party's name): made safe to show
// anywhere, including email subjects, and the same however it was typed.

// Bidi embeddings, overrides and isolates: they can make a name display as different text.
const BIDI_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/g
// Control characters (line breaks, tabs, NUL), separators and other whitespace.
const BREAKS = /[\p{Cc}\p{Z}\s]+/gu

/**
 * One line of text: Unicode-normalised (NFC, so "é" typed two ways is the same), bidi controls
 * dropped, control characters and runs of whitespace turned into one space, trimmed. With `max`,
 * cut to that many characters (code points, so an emoji isn't split in half).
 */
export function oneLine(value: string, max = Infinity): string {
  const line = value.normalize('NFC').replace(BIDI_CONTROLS, '').replace(BREAKS, ' ').trim()
  return Number.isFinite(max) ? [...line].slice(0, max).join('').trim() : line
}

/** Length in characters as people count them (code points), not UTF-16 units. */
export const charCount = (value: string) => [...value].length

/** A person's name: what they typed when signing up with a code, or what Google gave us. */
export const MAX_PERSON_NAME_LENGTH = 60
export const personName = (value: string) => oneLine(value, MAX_PERSON_NAME_LENGTH)
