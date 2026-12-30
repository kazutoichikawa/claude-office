import { bareId, taskRunOf, listOf, time, type CachedQuery } from '@/domain/desktopSync';

/** Claude Desktop のセッションに、最後に返答があった時刻と、最後に見た時刻（ミリ秒） */
export interface DesktopUpdate {
  /** Claude 側の ID（チャットの UUID、cse_… / session_…、trig_…、local_…） */
  id: string;
  at: number;
  readAt: number;
  /** セッションの URL と別の場所を開くとき（スケジュールのタスクが動かした回） */
  url?: string;
}

/** まだ読んでいない返答 */
export interface Unread {
  /** 返答があった時刻（ミリ秒） */
  at: number;
  url?: string;
}

/** セッション ID → まだ読んでいない返答 */
export type UnreadMap = Record<string, Unread>;

/** Claude Desktop の画面キャッシュから、チャット・Cowork・クラウドの Code・スケジュールのタスクの返答を取り出す。既読は Desktop の判断に合わせる */
export function updatesFromCache(queries: CachedQuery[]): DesktopUpdate[] {
  const out: DesktopUpdate[] = [];
  const byFlag = (id: unknown, at: number, unread: unknown, url?: string) => {
    if (typeof id === 'string' && at > 0) out.push({ id, at, readAt: unread === true ? 0 : at, ...(url ? { url } : {}) });
  };
  for (const q of queries) {
    const name = Array.isArray(q.queryKey) ? q.queryKey[0] : undefined;
    const list = listOf(q.state?.data);
    if (name === 'chat_conversation_list') {
      for (const x of list) {
        // 見た時刻が無いものは、未読と決めつけない
        if (typeof x.uuid === 'string' && x.last_read_at) out.push({ id: x.uuid, at: time(x.last_settled_at), readAt: time(x.last_read_at) });
      }
    } else if (name === 'cowork-remote-sessions') {
      for (const x of list) {
        if (x.isRunning) continue;
        const run = taskRunOf(x);
        if (run) byFlag(run.taskId, time(x.lastActivityAt), x.unread, run.url);
        else if (!x.scheduledTaskId) byFlag(x.sessionId, time(x.lastActivityAt), x.unread);
      }
    } else if (name === 'sessions_api_list_sessions') {
      for (const x of list) if (x.session_status !== 'running') byFlag(x.id, time(x.updated_at), x.unread);
    }
  }
  return out;
}

/** このアプリのセッションのうち、まだ読んでいない返答があるもの。reads はこのアプリで読んだとした時刻（セッション ID → ミリ秒） */
export function unreadOf(
  sessions: { id: string; url?: string; claudeDesktopSessionId?: string }[],
  updates: DesktopUpdate[],
  reads: Record<string, number>,
): UnreadMap {
  const out: UnreadMap = {};
  for (const u of updates) {
    if (u.at <= u.readAt) continue;
    const s = sessions.find((x) => x.claudeDesktopSessionId === u.id || (!!x.url && x.url.includes(bareId(u.id))));
    if (!s || u.at <= (reads[s.id] ?? 0) || u.at <= (out[s.id]?.at ?? 0)) continue;
    out[s.id] = { at: u.at, ...(u.url ? { url: u.url } : {}) };
  }
  return out;
}

/** 返答の新しい順のセッション ID */
export const newestUnread = (unread: UnreadMap): string[] => Object.keys(unread).sort((a, b) => unread[b].at - unread[a].at);
