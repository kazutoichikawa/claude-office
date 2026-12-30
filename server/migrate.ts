import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { DATABASE_URL, db, pool, redactedUrl } from '@server/db/client';

/** 接続先 DB が無ければ作る（同じサーバーの postgres DB に繋いで CREATE DATABASE） */
async function ensureDatabase(): Promise<void> {
  const url = new URL(DATABASE_URL);
  const name = decodeURIComponent(url.pathname.slice(1));
  url.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) {
      await admin.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
      console.log(`[db] created database ${name}`);
    }
  } finally {
    await admin.end();
  }
}

/** drizzle/ 配下の未適用マイグレーションを順に適用（履歴は drizzle.__drizzle_migrations） */
await ensureDatabase();
await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
console.log(`[db] migrations applied to ${redactedUrl()}`);
await pool.end();
