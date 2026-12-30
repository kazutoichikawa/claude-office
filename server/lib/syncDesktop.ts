import * as repo from '@server/repository';
import { publish } from '@server/lib/liveEvents';
import { listHookLogs, markHookLinked } from '@server/lib/hookLog';
import { readDesktopQueries } from '@server/lib/desktopCache';
import { listDesktopSessions } from '@server/lib/desktopSession';
import { bareId, itemsFromCache, missingItems } from '@/domain/desktopSync';
import { autoSessionTitle } from '@/domain/sessionState';
import { randomClaudeColor } from '@/domain/rules';
import type { Session } from '@/domain/types';

export interface SyncResult {
  added: Session[];
  /** Claude Desktop の一覧（チャット・Cowork・スケジュール）を読めたか */
  listRead: boolean;
}

let running: Promise<SyncResult> | null = null;

/**
 * Claude Desktop の一覧と見比べて、このアプリにいないセッションを未配属として足し、自動の名前を合わせる。
 * スマホなどで作ったものも、Claude Desktop の一覧に出ていれば入る。同時に頼まれたら1回にまとめる。
 */
export function syncDesktop(): Promise<SyncResult> {
  running ??= run().finally(() => {
    running = null;
  });
  return running;
}

async function run(): Promise<SyncResult> {
  const queries = await readDesktopQueries();
  const items = [...(await listDesktopSessions()), ...(queries ? itemsFromCache(queries) : [])];
  const current = await repo.listSessions();

  // 自動の名前を、Desktop で変わったタイトルに合わせる
  for (const s of current.filter((x) => x.autoTitle)) {
    const item = items.find((i) => i.id === s.claudeDesktopSessionId || (!!s.url && s.url.includes(bareId(i.id))));
    const updated = item?.title ? await repo.syncAutoTitle(s.id, autoSessionTitle(item.title, null)) : null;
    if (updated) publish({ type: 'session-updated', session: updated });
  }

  const missing = missingItems(
    items,
    {
      urls: current.flatMap((s) => (s.url ? [s.url] : [])),
      ids: current.flatMap((s) => [s.claudeCodeSessionId, s.claudeDesktopSessionId]).filter((v) => v !== undefined),
      dismissed: await repo.listDismissed(),
    },
    Date.now(),
  );
  const added: Session[] = [];
  for (const i of missing) {
    const session = await repo.registerUnassignedSession({
      title: autoSessionTitle(i.title, i.code?.cwd),
      color: randomClaudeColor(),
      // Code は、いまの状態がフックで届いていればそれに合わせる
      status: (i.code && listHookLogs().find((h) => h.sessionId === i.code?.claudeCodeSessionId && h.status)?.status) || 'idle',
      url: i.url,
      kind: i.kind,
      ...(i.code
        ? { claudeCodeSessionId: i.code.claudeCodeSessionId, claudeDesktopSessionId: i.id, claudeCodeCwd: i.code.cwd }
        : {}),
    });
    if (!session) continue;
    if (i.code) markHookLinked(session.id, i.code.claudeCodeSessionId);
    added.push(session);
    publish({ type: 'session-added', session });
  }
  return { added, listRead: queries !== null };
}
