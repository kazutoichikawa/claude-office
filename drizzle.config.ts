import { defineConfig } from 'drizzle-kit';

try {
  process.loadEnvFile();
} catch {
  /* .env なし */
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://postgres@localhost:5432/claude_company' },
  strict: true,
  verbose: true,
});
