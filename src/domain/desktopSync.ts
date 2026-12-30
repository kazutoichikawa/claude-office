import type { NewSessionKind } from '@/domain/types';

/** Claude Desktop の一覧にあったセッション1つ（このアプリに足すのに使う項目だけ） */
export interface DesktopItem {
  /** Claude 側の ID（チャットの UUID、cse_… / session_…、trig_…、local_…） */
  id: string;
  title: string;
  /** 開く URL */
  url: string;
  kind: NewSessionKind | null;
  /** 最後に動いた時刻（ミリ秒）。null なら古さで外さない（スケジュールのタスク） */
  activeAt: number | null;
  /** 作った時刻と、この一覧を取得した時刻（ミリ秒。チャットと Cowork だけ） */
  createdAt?: number;
  listedAt?: number;
  /** この Mac の Code のセッションだけ */
  code?: { claudeCodeSessionId: string; cwd: string | null };
}

/** この日数のあいだに動いたものだけを足す（昔のチャットまで全部は入れない） */
export const SYNC_DAYS = 7;

/** cse_01… と session_01… は同じセッションを指すので、頭を外して比べる */
export const bareId = (id: string): string => id.replace(/^(cse|session)_/, '');

/** Claude Desktop の画面キャッシュ（React Query）の1項目 */
export interface CachedQuery {
  queryKey?: unknown;
  state?: { data?: unknown; dataUpdatedAt?: unknown };
}

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((x): x is Row => typeof x === 'object' && x !== null) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
export const time = (...vs: unknown[]): number => Math.max(0, ...vs.map((v) => (typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() || 0 : 0)));
/** 無限スクロールの一覧（pages）と、1回分の一覧（data）のどちらでも行を取り出す */
export const listOf = (d: unknown): Row[] => {
  if (Array.isArray(d)) return rows(d);
  const o = (d ?? {}) as { pages?: unknown; data?: unknown };
  return o.pages ? rows(o.pages).flatMap((p) => rows(p.data)) : rows(o.data);
};
/** URL に入れてよい形の ID だけを通す */
const idOf = (v: unknown, re: RegExp): string | null => (typeof v === 'string' && re.test(v) ? v : null);

/** スケジュールのタスクが動かした Cowork なら、そのタスクと、動かした回の URL */
export function taskRunOf(x: Row): { taskId: string; url: string } | null {
  const id = idOf(x.sessionId, /^(cse|session)_[A-Za-z0-9]+$/);
  const taskId = idOf(x.scheduledTaskId, /^trig_[A-Za-z0-9]+$/);
  return id && taskId ? { taskId, url: `https://claude.ai/cowork/${id}` } : null;
}

/**
 * Claude Desktop の画面キャッシュ（React Query の queries）から、チャット・Cowork・スケジュールのタスク・クラウドの Code を取り出す。
 * アーカイブ済み・一時チャット・終了したタスクは外す。スケジュールのタスクが動かした Cowork も、タスクのほうで表すので外す。
 */
export function itemsFromCache(queries: CachedQuery[]): DesktopItem[] {
  const out = new Map<string, DesktopItem>();
  // 同じものがいくつもの一覧にあれば、新しく取得したほう
  const add = (i: DesktopItem) => {
    if ((out.get(i.id)?.listedAt ?? 0) <= (i.listedAt ?? 0)) out.set(i.id, i);
  };
  for (const q of queries) {
    const name = Array.isArray(q.queryKey) ? q.queryKey[0] : undefined;
    const list = listOf(q.state?.data);
    const listedAt = time(q.state?.dataUpdatedAt);
    if (name === 'chat_conversation_list') {
      for (const x of list) {
        const id = idOf(x.uuid, /^[0-9a-f-]{36}$/);
        if (!id || x.is_archived || x.is_temporary) continue;
        add({ id, title: str(x.name) ?? 'チャット', url: `https://claude.ai/chat/${id}`, kind: 'chat', activeAt: time(x.created_at, x.updated_at), createdAt: time(x.created_at), listedAt });
      }
    } else if (name === 'cowork-remote-sessions') {
      for (const x of list) {
        const id = idOf(x.sessionId, /^(cse|session)_[A-Za-z0-9]+$/);
        if (!id || x.isArchived || x.scheduledTaskId) continue;
        add({ id, title: str(x.title) ?? 'Cowork', url: `https://claude.ai/cowork/${id}`, kind: 'cowork', activeAt: time(x.createdAt, x.lastActivityAt), createdAt: time(x.createdAt), listedAt });
      }
    } else if (name === 'sessions_api_list_sessions') {
      for (const x of list) {
        const id = idOf(x.id, /^(cse|session)_[A-Za-z0-9]+$/);
        if (!id || x.session_status === 'archived') continue;
        add({ id, title: str(x.title) ?? 'Code', url: `https://claude.ai/code/${id}`, kind: 'code', activeAt: time(x.created_at, x.updated_at) });
      }
    } else if (name === 'saved-scheduled-tasks') {
      for (const x of list) {
        const id = idOf(x.id, /^trig_[A-Za-z0-9]+$/);
        if (!id || x.endedReason) continue;
        add({ id, title: str(x.displayName) ?? 'スケジュール', url: `https://claude.ai/scheduled-task/${id}`, kind: null, activeAt: null });
      }
    }
  }
  return [...out.values()];
}

/** 一覧のうち、このアプリにまだいない・削除したことのない・最近動いたもの */
export function missingItems(items: DesktopItem[], known: { urls: string[]; ids: string[]; dismissed: string[] }, now: number): DesktopItem[] {
  const dismissed = new Set(known.dismissed.map(bareId));
  const ids = new Set(known.ids);
  return items.filter((i) => {
    if (i.activeAt !== null && now - i.activeAt > SYNC_DAYS * 86_400_000) return false;
    const mine = [i.id, i.code?.claudeCodeSessionId].filter((v) => v !== undefined);
    if (mine.some((v) => ids.has(v) || dismissed.has(bareId(v)))) return false;
    return !known.urls.some((u) => u.includes(bareId(i.id)));
  });
}

/** スキルの知らせが届く前の、この長さのあいだに作られた会話を候補にする（ツールの許可を待つぶん、長めに） */
const START_WINDOW = 15 * 60_000;
/** 候補がいくつもあるとき、知らせの直前とみなす長さ */
const JUST_NOW = 90_000;

/**
 * スキルの知らせ（reportedAt）を送ってきた会話を、一覧から選ぶ。知らせのあとに取得した一覧だけを見る（古い一覧には、まだ載っていないことがある）。
 * まだ載っていなければ null、1つに決められなければ ambiguous。taken は、もう別の Claude のもの
 */
export function startedItem(items: DesktopItem[], o: { kind: NewSessionKind; reportedAt: number; taken: string[] }): DesktopItem | 'ambiguous' | null {
  const near = items.filter((i) => {
    if (i.kind !== o.kind || !i.createdAt || (i.listedAt ?? 0) < o.reportedAt) return false;
    if (i.createdAt > o.reportedAt || i.createdAt < o.reportedAt - START_WINDOW) return false;
    return !o.taken.some((u) => u.includes(bareId(i.id)));
  });
  if (near.length <= 1) return near[0] ?? null;
  const justNow = near.filter((i) => (i.createdAt ?? 0) >= o.reportedAt - JUST_NOW);
  return justNow.length === 1 ? justNow[0] : 'ambiguous';
}

/** Claude Desktop を開いた記録（token は開いた Claude の目印） */
export interface Opened {
  token: string;
  kind: NewSessionKind;
  at: number;
}

/** Claude の時計とのずれとして許す長さ */
const CLOCK_SLACK = 5_000;

/**
 * Desktop を開いたあとに始まった会話を、一覧から選ぶ。会話は、その直前に同じ種類で開いた Claude のもの。
 * まだ載っていなければ null、1つに決められなければ ambiguous。taken は、もう別の Claude のもの
 */
export function openedItem(items: DesktopItem[], o: { token: string; opened: Opened[]; taken: string[] }): DesktopItem | 'ambiguous' | null {
  const mine = items.filter((i) => {
    const at = i.createdAt;
    if (!at || o.taken.some((u) => u.includes(bareId(i.id)))) return false;
    const before = o.opened.filter((p) => p.kind === i.kind && p.at <= at + CLOCK_SLACK).sort((a, b) => b.at - a.at);
    return before[0]?.token === o.token;
  });
  return mine.length > 1 ? 'ambiguous' : (mine[0] ?? null);
}

/** URL の中の Claude 側の ID（削除したものを覚えるのに使う） */
export function idFromUrl(url: string): string | null {
  return /(?:cse|session|trig|local|cshk)_[A-Za-z0-9-]+|[0-9a-f]{8}-[0-9a-f-]{27}/.exec(url)?.[0] ?? null;
}
