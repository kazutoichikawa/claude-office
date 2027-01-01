import * as repo from '@server/repository';
import { linkUrl } from '@server/lib/linkUrl';
import { publish } from '@server/lib/liveEvents';
import { renameByPrompt } from '@server/lib/renameByPrompt';
import { readDesktopQueries } from '@server/lib/desktopCache';
import { firstPromptFromCache } from '@/domain/chatReply';
import { itemsFromCache, openedItem, type DesktopItem, type Opened } from '@/domain/desktopSync';
import type { Session, StartKind } from '@/domain/types';
import { errorForLog } from '@/domain/secrets';

/**
 * チャット・Cowork を、URL を貼らずに紐づける。始まった会話を Claude Desktop の一覧から見つける（一覧に載るまで裏で待つ）。
 * ボタンで Desktop を開いたあとに増えた会話を選ぶ。
 * 1つに決められなければ何もしない（画面で URL を貼ってもらう）
 */
const EVERY_MS = 3_000;
const OPEN_LIMIT_MS = 30 * 60_000;
const NAME_LIMIT_MS = 2 * 60_000;

/** Desktop を開いた記録（古い順。サーバーを再起動すると消える） */
let opened: Opened[] = [];
const running = new Set<string>();

/** 送信を待っている Claude（種類が無いのはスケジュール）。もう紐づいた・消えたなら null */
async function waitingSession(token: string) {
  const s = await repo.findSessionByLinkToken(token);
  return s && !s.url && s.kind !== 'code' ? s.id : null;
}

/** 紐づいた会話の最初のメッセージから、名前を合わせる。会話は遅れて記録に載るので、しばらく待つ。そのあいだに名前が変わったか、消えたらやめる */
async function nameFromChat(linked: Session, url: string): Promise<void> {
  const until = Date.now() + NAME_LIMIT_MS;
  while (Date.now() < until) {
    const now = await repo.getSession(linked.id);
    if (now?.title !== linked.title) return;
    const prompt = firstPromptFromCache((await readDesktopQueries()) ?? [], url);
    if (prompt) {
      const renamed = await renameByPrompt(now, prompt);
      if (renamed) publish({ type: 'session-updated', session: renamed });
      return;
    }
    await new Promise((r) => setTimeout(r, EVERY_MS));
  }
}

/** 見つかるまで、数秒ごとに一覧を見る。until は、あきらめる時刻 */
async function poll(key: string, token: string, until: () => number, pick: (items: DesktopItem[], taken: string[]) => DesktopItem | 'ambiguous' | null) {
  if (running.has(key)) return;
  running.add(key);
  try {
    while (Date.now() < until()) {
      const id = await waitingSession(token);
      if (!id) return;
      const [all, tasks, queries] = await Promise.all([repo.listSessions(), repo.listTasks(), readDesktopQueries()]);
      // 未配属で、タスクも受け持っていないものは、同期で先に足されただけかもしれないので、候補に残す
      const taken = all.filter((s) => s.departmentId !== null || tasks.some((t) => t.sessionId === s.id)).flatMap((s) => (s.url ? [s.url] : []));
      const found = pick(itemsFromCache(queries ?? []), taken);
      if (found && found !== 'ambiguous') {
        const linked = await linkUrl(id, found.url);
        if (typeof linked === 'string') return;
        publish({ type: 'session-linked', session: linked });
        return await nameFromChat(linked, found.url);
      }
      await new Promise((r) => setTimeout(r, EVERY_MS));
    }
  } finally {
    running.delete(key);
  }
}

export function watchOpened(token: string, kind: StartKind): void {
  if (kind === 'code') return; // Code はフックで紐づく
  const now = Date.now();
  opened = [...opened.filter((o) => now - o.at < OPEN_LIMIT_MS), { token, kind, at: now }];
  const until = () => Math.max(0, ...opened.filter((o) => o.token === token).map((o) => o.at)) + OPEN_LIMIT_MS;
  void poll(`open:${token}`, token, until, (items, taken) => openedItem(items, { token, opened, taken })).catch((e) => console.error('[link] 紐づけに失敗しました', errorForLog(e)));
}
