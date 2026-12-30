import { EventEmitter } from 'node:events';
import type { Session, SessionStatus } from '../../src/domain/types';
import type { FlowRun } from '../../src/domain/flow';
import type { UnreadMap } from '../../src/domain/unread';

/** 画面へのお知らせ（Server-Sent Events で配る） */
export type LiveEvent =
  | { type: 'session-status'; sessionId: string; status: SessionStatus; claudeDesktopSessionId?: string }
  /** 作成した Code のセッションが、送信された Claude Code のセッションに結びついた（url なども変わる） */
  | { type: 'session-linked'; session: Session }
  /** Claude Desktop で始めた Code のセッションを、未紐づけとして自動で足した */
  | { type: 'session-added'; session: Session }
  /** セッションの名前などが変わった */
  | { type: 'session-updated'; session: Session }
  /** セッションが外れた。未紐づけのものが部署の Claude に連携されたか、Claude Desktop で消えた（title がある） */
  | { type: 'session-removed'; sessionId: string; title?: string }
  /** まだ読んでいない返答が変わった（全部を送る） */
  | { type: 'unread'; unread: UnreadMap }
  /** フローの工程の実行が始まった・終わった */
  | { type: 'flow-run'; run: FlowRun };

const hub = new EventEmitter();
hub.setMaxListeners(0);

export const publish = (e: LiveEvent) => hub.emit('event', e);

/** 購読する。戻り値は購読解除 */
export function subscribe(listener: (e: LiveEvent) => void): () => void {
  hub.on('event', listener);
  return () => hub.off('event', listener);
}
