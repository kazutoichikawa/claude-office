import { EventEmitter } from 'node:events';
import type { SessionStatus } from '../../src/domain/types';

/** 画面へのお知らせ（Server-Sent Events で配る） */
export type LiveEvent = { type: 'session-status'; sessionId: string; status: SessionStatus };

const hub = new EventEmitter();
hub.setMaxListeners(0);

export const publish = (e: LiveEvent) => hub.emit('event', e);

/** 購読する。戻り値は購読解除 */
export function subscribe(listener: (e: LiveEvent) => void): () => void {
  hub.on('event', listener);
  return () => hub.off('event', listener);
}
