import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '@server/db/schema';

// .env があれば読み込む（DB_FILE / API_PORT）
try {
  process.loadEnvFile();
} catch {
  /* .env なし */
}

/** データの保存先（SQLite のファイル）。画面のサーバーから読めないよう、プロジェクトの外に置く */
export const DB_FILE =
  process.env.DB_FILE || path.join(homedir(), 'Library/Application Support/Claude Office/claude-office.db');

mkdirSync(path.dirname(DB_FILE), { recursive: true, mode: 0o700 });
export const sqlite = new Database(DB_FILE);
chmodSync(DB_FILE, 0o600); // 自分だけが読める（-wal・-shm も同じ権限で作られる）
sqlite.pragma('journal_mode = WAL'); // 書き込みの途中でも、DBeaver などから読める
sqlite.pragma('foreign_keys = ON'); // 接続ごとに要る。ON DELETE CASCADE もこれで効く

export const db = drizzle(sqlite, { schema });
