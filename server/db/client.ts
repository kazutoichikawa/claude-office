import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '@server/db/schema';

// .env があれば読み込む（DATABASE_URL / API_PORT）
try {
  process.loadEnvFile();
} catch {
  /* .env なし */
}

if (!process.env.DATABASE_URL) {
  console.warn('[db] DATABASE_URL が未設定です。.env.example をコピーして .env を作り、パスワードを設定してください');
}

export const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://postgres@localhost:5432/claude_company';

export const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 5 });
export const db = drizzle(pool, { schema });

/** ログ用：パスワードを伏せた接続先 */
export function redactedUrl(url = DATABASE_URL): string {
  const u = new URL(url);
  if (u.password) u.password = '****';
  return u.toString();
}
