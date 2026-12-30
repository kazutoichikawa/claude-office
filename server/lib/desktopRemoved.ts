import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import * as repo from '../repository';
import { readDesktopQueries } from './desktopCache';
import { listCodeRecordIds } from './desktopSession';
import { publish } from './liveEvents';
import { goneIds, listsFromCache, type SeenMap } from '../../src/domain/desktopRemoved';

/**
 * Claude Desktop で消したセッションを、オフィスからも外す。
 * 一覧に載っているのを一度見たものだけを対象にし、いなくなった状態がしばらく続いたら外す。
 * Desktop に戻したとき（アーカイブの解除など）にまた同期できるよう、「削除したことがある」とは覚えない。
 */
const FILE = process.env.DESKTOP_SEEN_FILE ?? path.join(homedir(), 'Library/Application Support/claude-company/seen.json');
const CHECK_EVERY_MS = 5_000;
/** いなくなってから外すまで（書き換えの途中を消えたと間違えないように） */
const CONFIRM_MS = 15_000;

let seen: SeenMap | null = null;
/** ID → いなくなったのに気づいた時刻 */
const missingSince = new Map<string, number>();

async function check(): Promise<void> {
  const [queries, codeIds, sessions] = await Promise.all([readDesktopQueries(), listCodeRecordIds(), repo.listSessions()]);
  seen ??= (await readFile(FILE, 'utf8').then(JSON.parse).catch(() => ({}))) as SeenMap;
  const before = JSON.stringify(seen);
  const lists = [
    ...(queries ? listsFromCache(queries) : []),
    { key: 'local-code', items: Object.fromEntries(codeIds.map((id) => [id, 0])), complete: true },
  ];
  const sessionsOf = (id: string) => sessions.filter((s) => s.claudeDesktopSessionId === id || (!!s.url && s.url.includes(id)));

  // オフィスにいるものだけを覚える
  for (const id of Object.keys(seen)) if (!sessionsOf(id).length) delete seen[id];
  for (const l of lists) for (const [id, at] of Object.entries(l.items)) if (sessionsOf(id).length) seen[id] = { key: l.key, at };

  const gone = new Set(goneIds(seen, lists));
  for (const id of missingSince.keys()) if (!gone.has(id)) missingSince.delete(id);
  for (const id of gone) {
    const since = missingSince.get(id) ?? Date.now();
    missingSince.set(id, since);
    if (Date.now() - since < CONFIRM_MS) continue;
    for (const session of sessionsOf(id)) {
      if (!(await repo.removeSession(session.id))) continue;
      console.log('[desktop] Claude Desktop で消えたので、オフィスから外しました', JSON.stringify(session));
      publish({ type: 'session-removed', sessionId: session.id, title: session.title });
    }
    delete seen[id];
    missingSince.delete(id);
  }

  if (JSON.stringify(seen) !== before) {
    await mkdir(path.dirname(FILE), { recursive: true });
    await writeFile(FILE, JSON.stringify(seen));
  }
}

export function watchDesktopRemoved(): void {
  const loop = async () => {
    await check().catch((e) => console.error('[desktop] 消えたセッションを確かめられませんでした', e));
    setTimeout(loop, CHECK_EVERY_MS);
  };
  void loop();
}
