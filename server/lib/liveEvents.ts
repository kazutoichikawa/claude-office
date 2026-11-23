import { EventEmitter } from 'node:events';
import type { Session, SessionStatus } from '../../src/domain/types';
import type { FlowRun } from '../../src/domain/flow';

/** 画面へのお知らせ（Server-Sent Events で配る） */
export type LiveEvent =
  | { type: 'session-status'; sessionId: string; status: SessionStatus; claudeDesktopSessionId?: string }
  /** 作成した Code のセッションが、送信された Claude Code のセッションに結びついた（url なども変わる） */
  | { type: 'session-linked'; session: Session }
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
