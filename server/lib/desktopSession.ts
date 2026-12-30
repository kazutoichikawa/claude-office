import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { DesktopItem } from '../../src/domain/desktopSync';
import { claudeCodeOpenUrl, isDesktopSessionId } from '../../src/domain/sessionState';

/**
 * Claude Desktop がこの Mac に保存している Code のセッションの記録（…/claude-code-sessions/<a>/<b>/local_….json）。
 * 公開された仕様ではないので、読めない・形が違うものは飛ばす。
 */
const ROOT = process.env.CLAUDE_DESKTOP_SESSIONS_DIR ?? path.join(homedir(), 'Library/Application Support/Claude/claude-code-sessions');

/** この Mac にある Code のセッションの一覧（アーカイブ済みとスケジュールの実行分は外す） */
export async function listDesktopSessions(): Promise<DesktopItem[]> {
  const out: DesktopItem[] = [];
  const entries = await readdir(ROOT, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (!e.isFile() || !/^local_.+\.json$/.test(e.name)) continue;
    try {
      const j = JSON.parse(await readFile(path.join(e.parentPath, e.name), 'utf8')) as Record<string, unknown>;
      const { sessionId: id, cliSessionId: cc } = j;
      if (!isDesktopSessionId(id) || typeof cc !== 'string' || j.isArchived || j.scheduledTaskId) continue;
      const cwd = typeof j.cwd === 'string' ? j.cwd : null;
      out.push({
        id,
        title: typeof j.title === 'string' ? j.title : '',
        url: claudeCodeOpenUrl({ claudeCodeSessionId: cc, claudeDesktopSessionId: id }) ?? '',
        kind: 'code',
        activeAt: Math.max(Number(j.createdAt) || 0, Number(j.lastActivityAt) || 0),
        code: { claudeCodeSessionId: cc, cwd },
      });
    } catch {
      // 書き換え中・形が違うものは飛ばす
    }
  }
  return out;
}
