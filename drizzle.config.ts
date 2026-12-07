import { defineConfig } from 'drizzle-kit'
 
export default defineConfig({
  dialect: 'sqlite',
  schema: ['./src/data/auth-schema.ts', './src/data/schema.ts'],
  out: './migrations',
})
