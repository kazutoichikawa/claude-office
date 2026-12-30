import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { isDesktopSessionId } from '../../src/domain/sessionState';

/**
 * Claude Desktop がこの Mac に保存している Code のセッションの記録（…/claude-code-sessions/<a>/<b>/local_….json）。
 * 公開された仕様ではないので、読めない・形が違うときは null を返し、呼び出し側は無くても動くようにする。
 */
const ROOT = process.env.CLAUDE_DESKTOP_SESSIONS_DIR ?? path.join(homedir(), 'Library/Application Support/Claude/claude-code-sessions');

export interface DesktopSession {
  title: string | null;
  /** スケジュールのタスクが動かしたセッション */
  scheduled: boolean;
}

/** 見つけたファイルの場所（セッション ID → パス） */
const found = new Map<string, string>();

async function locate(id: string): Promise<string | null> {
  const known = found.get(id);
  if (known) return known;
  const dirs = async (dir: string) =>
    (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => path.join(dir, d.name));
  for (const a of await dirs(ROOT)) {
    for (const b of await dirs(a)) {
      if (!(await readdir(b)).includes(`${id}.json`)) continue;
      const file = path.join(b, `${id}.json`);
      found.set(id, file);
      return file;
    }
  }
  return null;
}

export async function readDesktopSession(id: string): Promise<DesktopSession | null> {
  if (!isDesktopSessionId(id)) return null;
  try {
    const file = await locate(id);
    if (!file) return null;
    const j = JSON.parse(await readFile(file, 'utf8')) as { title?: unknown; scheduledTaskId?: unknown };
    return { title: typeof j.title === 'string' ? j.title : null, scheduled: !!j.scheduledTaskId };
  } catch {
    return null;
  }
}
