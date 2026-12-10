// What people type into the sign-up code form, made comparable before it reaches Better Auth.
import { MAX_PERSON_NAME_LENGTH, personName } from '../../domain/text'

export const MAX_NAME_LENGTH = MAX_PERSON_NAME_LENGTH

/**
 * The 6-digit code as typed or pasted: full-width digits (from some phone keyboards) become ASCII,
 * and spaces and hyphens ("493 817", "493-817") are dropped. Anything else is left for the
 * 6-digit check to refuse.
 */
export const readCode = (value: string) => value.normalize('NFKC').replace(/[\s-]/g, '')

/**
 * The person's name, on one line (domain/text.ts): no line breaks, control characters or bidi
 * overrides, so a crafted form can't break the invite emails' subject or disguise a name. Cut to
 * MAX_NAME_LENGTH characters.
 */
export const readName = personName
