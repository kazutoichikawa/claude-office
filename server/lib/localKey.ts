import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** 鍵とフックのソケットを置くフォルダ。自分だけが開ける（vite.config.ts とフックの設定も、同じ場所を見る） */
const STATE_DIR = process.env.CLAUDE_OFFICE_STATE_DIR ?? path.join(homedir(), 'Library/Application Support/claude-company');
export const HOOK_SOCKET = path.join(STATE_DIR, 'hooks.sock');
/** 画面のサーバー（Vite）が API に渡す鍵のヘッダー */
export const KEY_HEADER = 'x-claude-office-key';

/** API の鍵。無ければ作る */
function loadKey(): Buffer {
  mkdirSync(STATE_DIR, { recursive: true });
  chmodSync(STATE_DIR, 0o700);
  const file = path.join(STATE_DIR, 'api-key');
  try {
    writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    chmodSync(file, 0o600);
  }
  const key = readFileSync(file, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error(`API の鍵が壊れています。消してから起動し直してください：${file}`);
  return Buffer.from(key);
}

const key = loadKey();

export function isKey(value: unknown): boolean {
  const given = Buffer.from(typeof value === 'string' ? value : '');
  return given.length === key.length && timingSafeEqual(given, key);
}
