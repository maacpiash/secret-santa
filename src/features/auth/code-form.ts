/*
 * Secret Santa: a web app for running Secret Santa gift swaps, with private draws.
 * Copyright (C) 2026  Mohammad Abdul Ahad Chowdhury
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */
// What people type into the sign-up code form, made comparable before it reaches Better Auth.
import { MAX_PERSON_NAME_LENGTH, personName } from '../../domain/text'

export const MAX_NAME_LENGTH = MAX_PERSON_NAME_LENGTH

/**
 * The 6-digit code as typed or pasted: full-width digits (from some phone keyboards) become ASCII,
 * and spaces and hyphens ("493 817", "493-817") are dropped. Anything else is left for the
 * 6-digit check to refuse.
 */
export const readCode = (value: string) => value.normalize('NFKC').replaceAll(/[\s-]/g, '')

/**
 * The person's name, on one line (domain/text.ts): no line breaks, control characters or bidi
 * overrides, so a crafted form can't break the invite emails' subject or disguise a name. Cut to
 * MAX_NAME_LENGTH characters.
 */
export const readName = personName
