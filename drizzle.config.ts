// Migrationen nur ergänzend: Löschen/Umbenennen erst ein Release später (README, „Datenbank ändern“, tests/migrations.test.ts)
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: './server/database/schema.ts',
  out: './server/database/migrations',
  dbCredentials: { url: process.env.NUXT_DB_PATH || './data/db/planner.sqlite' },
})
