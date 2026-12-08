import { defineConfig } from 'drizzle-kit'
 
export default defineConfig({
  dialect: 'sqlite',
  schema: ['./src/infrastructure/data/auth-schema.ts', './src/infrastructure/data/schema.ts'],
  out: './migrations',
})
