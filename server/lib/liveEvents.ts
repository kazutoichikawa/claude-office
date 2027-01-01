import { EventEmitter } from 'node:events';
import type { Session, SessionStatus, Task } from '@/domain/types';
import type { TicketList } from '@/domain/ticket';
import type { LatestRuns } from '@/domain/latestRun';
import type { UnreadMap } from '@/domain/unread';

/** 画面へのお知らせ（Server-Sent Events で配る） */
export type LiveEvent =
  | { type: 'session-status'; sessionId: string; status: SessionStatus; claudeDesktopSessionId?: string }
  /** 作成した Code のセッションが、送信された Claude Code のセッションに結びついた（url なども変わる） */
  | { type: 'session-linked'; session: Session }
  /** セッションが足された。Claude Desktop で始めたもの（未配属）か、部署に追加したもの */
  | { type: 'session-added'; session: Session }
  /** セッションの名前などが変わった */
  | { type: 'session-updated'; session: Session }
  /** セッションが外れた。未配属のものが部署の Claude に連携されたか、削除されたか、Claude Desktop で消えた（title がある） */
  | { type: 'session-removed'; sessionId: string; title?: string }
  /** まだ読んでいない返答が変わった（全部を送る） */
  | { type: 'unread'; unread: UnreadMap }
  /** スケジュールのタスクの最新の回が変わった（全部を送る） */
  | { type: 'latest-runs'; runs: LatestRuns }
  /** タスクが作成・編集された（ほかに開いている画面を合わせる） */
  | { type: 'task-changed'; task: Task }
  /** タスクの Claude が、手順を書き終えた・作業を終えた */
  | { type: 'task-updated'; task: Task }
  /** タスクを Jira に移した。from は元のタスク、to は代わりになるチケットの ID（チケットは、続けて届く tickets にある） */
  | { type: 'task-moved'; from: string; to: string }
  /** Jira のチケットを取得した（全部を送る） */
  | ({ type: 'tickets' } & TicketList);

const hub = new EventEmitter();
hub.setMaxListeners(0);

export const publish = (e: LiveEvent) => hub.emit('event', e);

/** 購読する。戻り値は購読解除 */
export function subscribe(listener: (e: LiveEvent) => void): () => void {
  hub.on('event', listener);
  return () => hub.off('event', listener);
}
