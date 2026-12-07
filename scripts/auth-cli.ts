// Used ONLY by `auth generate`. Never imported by the Worker.
import { betterAuth } from 'better-auth'
import { createAuthOptions, noopSenders } from '../src/infrastructure/auth/options'

export const auth = betterAuth(createAuthOptions(noopSenders))
