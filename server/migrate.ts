import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { DB_FILE, db, sqlite } from '@server/db/client';

/**
 * drizzle/ 配下の未適用マイグレーションを順に適用（履歴は __drizzle_migrations）。
 * SQLite は列の変更でテーブルを作り直すことがあり、外部キーが有効なままだと子の行まで消えるので、そのあいだだけ切る
 */
sqlite.pragma('foreign_keys = OFF');
migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
const broken = sqlite.pragma('foreign_key_check') as unknown[];
sqlite.close();
if (broken.length) throw new Error(`親の無い行が ${broken.length} 件あります：${DB_FILE}`);
console.log(`[db] migrations applied to ${DB_FILE}`);
