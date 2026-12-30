import * as repo from '@server/repository';
import { linkUrl } from '@server/lib/linkUrl';
import { publish } from '@server/lib/liveEvents';
import { readDesktopQueries } from '@server/lib/desktopCache';
import { itemsFromCache, openedItem, startedItem, type DesktopItem, type Opened } from '@/domain/desktopSync';
import type { NewSessionKind } from '@/domain/types';

/**
 * チャット・Cowork を、URL を貼らずに紐づける。始まった会話を Claude Desktop の一覧から見つける（一覧に載るまで裏で待つ）。
 * - watchOpened：ボタンで Desktop を開いたとき。そのあとに増えた会話を選ぶ
 * - findReported：スキルから目印が届いたとき。知らせの直前に始まった会話を選ぶ（いくつも同時に始めても見分けやすい）
 * 1つに決められなければ何もしない（画面で URL を貼ってもらう）
 */
const EVERY_MS = 3_000;
const REPORT_LIMIT_MS = 10 * 60_000;
const OPEN_LIMIT_MS = 30 * 60_000;

/** Desktop を開いた記録（古い順。サーバーを再起動すると消える） */
let opened: Opened[] = [];
const running = new Set<string>();

/** 送信を待っている Claude。もう紐づいた・消えたなら null */
async function waitingSession(token: string) {
  const s = await repo.findSessionByLinkToken(token);
  return s && !s.url && (s.kind === 'chat' || s.kind === 'cowork') ? { id: s.id, kind: s.kind } : null;
}

/** 見つかるまで、数秒ごとに一覧を見る。until は、あきらめる時刻 */
async function poll(key: string, token: string, until: () => number, pick: (items: DesktopItem[], kind: NewSessionKind, taken: string[]) => DesktopItem | 'ambiguous' | null) {
  if (running.has(key)) return;
  running.add(key);
  try {
    while (Date.now() < until()) {
      const session = await waitingSession(token);
      if (!session) return;
      const [all, tasks, queries] = await Promise.all([repo.listSessions(), repo.listTasks(), readDesktopQueries()]);
      // 未配属で、タスクも受け持っていないものは、同期で先に足されただけかもしれないので、候補に残す
      const taken = all.filter((s) => s.departmentId !== null || tasks.some((t) => t.sessionId === s.id)).flatMap((s) => (s.url ? [s.url] : []));
      const found = pick(itemsFromCache(queries ?? []), session.kind, taken);
      if (found && found !== 'ambiguous') {
        const linked = await linkUrl(session.id, found.url);
        if (typeof linked !== 'string') publish({ type: 'session-linked', session: linked });
        return;
      }
      await new Promise((r) => setTimeout(r, EVERY_MS));
    }
  } finally {
    running.delete(key);
  }
}

export function watchOpened(token: string, kind: NewSessionKind): void {
  if (kind === 'code') return; // Code はフックで紐づく
  const now = Date.now();
  opened = [...opened.filter((o) => now - o.at < OPEN_LIMIT_MS), { token, kind, at: now }];
  const until = () => Math.max(0, ...opened.filter((o) => o.token === token).map((o) => o.at)) + OPEN_LIMIT_MS;
  void poll(`open:${token}`, token, until, (items, _, taken) => openedItem(items, { token, opened, taken })).catch((e) => console.error('[link] 紐づけに失敗しました', e));
}

export function findReported(token: string): void {
  const reportedAt = Date.now();
  void poll(`report:${token}`, token, () => reportedAt + REPORT_LIMIT_MS, (items, kind, taken) => startedItem(items, { kind, reportedAt, taken })).catch((e) =>
    console.error('[link] 紐づけに失敗しました', e),
  );
}
