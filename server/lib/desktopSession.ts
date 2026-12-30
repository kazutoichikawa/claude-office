import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { DesktopItem } from '@/domain/desktopSync';
import type { DesktopUpdate } from '@/domain/unread';
import { claudeCodeOpenUrl, isClaudeCodeSessionId, isDesktopSessionId } from '@/domain/sessionState';

/**
 * Claude Desktop がこの Mac に保存している Code のセッションの記録（…/claude-code-sessions/<a>/<b>/local_….json）。
 * 公開された仕様ではないので、読めない・形が違うものは飛ばす。
 */
const ROOT = process.env.CLAUDE_DESKTOP_SESSIONS_DIR ?? path.join(homedir(), 'Library/Application Support/Claude/claude-code-sessions');

type Row = Record<string, unknown>;

/** 記録を1つずつ読む（アーカイブ済みとスケジュールの実行分は外す） */
async function readRecords(): Promise<Row[]> {
  const out: Row[] = [];
  const entries = await readdir(ROOT, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (!e.isFile() || !/^local_.+\.json$/.test(e.name)) continue;
    try {
      const j = JSON.parse(await readFile(path.join(e.parentPath, e.name), 'utf8')) as Row;
      if (isDesktopSessionId(j.sessionId) && !j.isArchived && !j.scheduledTaskId) out.push(j);
    } catch {
      // 書き換え中・形が違うものは飛ばす
    }
  }
  return out;
}

const at = (...vs: unknown[]) => Math.max(...vs.map((v) => Number(v) || 0));

/** この Mac にある Code のセッションの一覧 */
export async function listDesktopSessions(): Promise<DesktopItem[]> {
  return (await readRecords()).flatMap((j) => {
    const { sessionId: id, cliSessionId: cc } = j;
    if (!isDesktopSessionId(id) || !isClaudeCodeSessionId(cc)) return [];
    return [{
      id,
      title: typeof j.title === 'string' ? j.title : '',
      url: claudeCodeOpenUrl({ claudeCodeSessionId: cc, claudeDesktopSessionId: id }) ?? '',
      kind: 'code' as const,
      activeAt: at(j.createdAt, j.lastActivityAt),
      code: { claudeCodeSessionId: cc, cwd: typeof j.cwd === 'string' ? j.cwd : null },
    }];
  });
}

/** この Mac の Code のセッションに、最後に返答があった時刻と見た時刻。作業中（turnOpenAt がある）は、まだ返答が無いものとして at を 0 にする */
export async function listCodeUpdates(): Promise<DesktopUpdate[]> {
  return (await readRecords()).map((j) => ({
    id: String(j.sessionId),
    at: j.turnOpenAt ? 0 : at(j.lastTurnEdgeAt),
    readAt: at(j.lastFocusedAt, j.latestUserFrameAt),
  }));
}

/** この Mac にある Code のセッションの記録すべての ID（アーカイブ済みなども含む） */
export async function listCodeRecordIds(): Promise<string[]> {
  const entries = await readdir(ROOT, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries.flatMap((e) => (e.isFile() ? (/^(local_.+)\.json$/.exec(e.name)?.[1] ?? []) : []));
}
