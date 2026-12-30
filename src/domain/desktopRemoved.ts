import { bareId, listOf, time, type CachedQuery } from '@/domain/desktopSync';

/** Claude Desktop の一覧1つに、いま載っているもの */
export interface DesktopList {
  /** どの一覧か（アカウントごと）。別のアカウントの一覧と見比べないために使う */
  key: string;
  /** ID（bareId）→ 最後に動いた時刻 */
  items: Record<string, number>;
  /** 全件が載っている（続きのページが無い） */
  complete: boolean;
}

/** 一覧に載っていたことのあるもの：ID（bareId）→ どの一覧に、最後に動いた時刻がいつで載っていたか */
export type SeenMap = Record<string, { key: string; at: number }>;

const ID_OF: Record<string, string> = {
  chat_conversation_list: 'uuid',
  'cowork-remote-sessions': 'sessionId',
  'saved-scheduled-tasks': 'id',
};

/**
 * Claude Desktop の画面キャッシュから、いま載っている ID を一覧ごとに取り出す。
 * クラウドの Code の一覧は実行中・一時停止中だけを映し、終わっただけでも消えるので使わない。
 * スター付きのチャットの一覧は「まだある」とわかるように入れるが、ふつうの一覧を優先して覚えるように先に並べる
 */
export function listsFromCache(queries: CachedQuery[]): DesktopList[] {
  const starred = (q: CachedQuery) => Array.isArray(q.queryKey) && q.queryKey[0] === 'chat_conversation_list' && q.queryKey[2] !== 'infinite';
  return [...queries].sort((a, b) => Number(starred(b)) - Number(starred(a))).flatMap((q) => {
    const key = Array.isArray(q.queryKey) ? q.queryKey : [];
    const idKey = ID_OF[String(key[0])];
    if (!idKey || !q.state?.data) return [];
    const data = q.state.data as { has_more?: unknown; pages?: { has_more?: unknown }[] };
    const items: Record<string, number> = {};
    for (const x of listOf(data)) {
      const id = x[idKey];
      if (typeof id === 'string') items[bareId(id)] = time(x.updated_at, x.lastActivityAt, x.created_at, x.createdAt);
    }
    // 続きがあるかがわからない Cowork は、全件とは決めつけない。タスクの一覧は全件
    const complete = key[0] === 'saved-scheduled-tasks' || (data.pages ? data.pages.at(-1)?.has_more : data.has_more) === false;
    return [{ key: JSON.stringify(key), items, complete }];
  });
}

/**
 * 前は載っていたのに、同じ一覧からいなくなった ID。
 * 一覧が空・無い（ログアウト、アカウントの切り替え、読み込み途中）ときは判断しない。
 * 続きのある一覧では、載っているいちばん古いものより新しく動いたのに無いものだけを数える（古くて押し出されただけのものを除く）
 */
export function goneIds(seen: SeenMap, lists: DesktopList[]): string[] {
  const byKey = new Map(lists.map((l) => [l.key, l]));
  return Object.entries(seen).flatMap(([id, s]) => {
    const list = byKey.get(s.key);
    const times = Object.values(list?.items ?? {});
    if (!list || !times.length || lists.some((l) => id in l.items)) return [];
    return list.complete || s.at > Math.min(...times) ? [id] : [];
  });
}
