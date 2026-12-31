import { homedir } from 'node:os';
import path from 'node:path';
import { defineConfig } from 'drizzle-kit';

try {
  process.loadEnvFile();
} catch {
  /* .env なし */
}

export default defineConfig({
  dialect: 'sqlite',
  schema: './server/db/schema.ts',
  out: './drizzle',
  // server/db/client.ts の DB_FILE と同じ場所
  dbCredentials: { url: process.env.DB_FILE || path.join(homedir(), 'Library/Application Support/Claude Office/claude-office.db') },
  strict: true,
  verbose: true,
});
