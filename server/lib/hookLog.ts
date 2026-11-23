import type { SessionStatus } from '../../src/domain/types';
import { hookCandidates, type HookCandidate, type HookInput } from '../../src/domain/sessionState';

/** 直近に届いたフック（デバッグ用。GET /api/hooks/recent で見る） */
export type HookLog = {
  at: string;
  event: unknown;
  notificationType?: unknown;
  sessionId: unknown;
  /** Claude Desktop 側の Code セッション ID（フックの URL の ?host_session=local_…） */
  hostSessionId?: string;
  cwd?: unknown;
  status: SessionStatus | null;
  /** 結びついたこのアプリのセッション ID */
  matched: string | null;
};

const MAX_LOGS = 100;
const recentHooks: HookLog[] = [];

export function logHook(
  h: (HookInput & { cwd?: unknown }) | null,
  status: SessionStatus | null,
  matched: string | null,
  hostSessionId?: string,
): void {
  recentHooks.unshift({
    at: new Date().toISOString(),
    event: h?.hook_event_name,
    notificationType: h?.notification_type,
    sessionId: h?.session_id,
    ...(hostSessionId ? { hostSessionId } : {}),
    cwd: h?.cwd,
    status,
    matched,
  });
  recentHooks.length = Math.min(recentHooks.length, MAX_LOGS);
}

export const listHookLogs = (): readonly HookLog[] => recentHooks;

/** 連携先として選べる Claude Code のセッション（直近にフックを送ってきたもの。サーバーを再起動すると空になる） */
export const listHookCandidates = (): HookCandidate[] => hookCandidates([...recentHooks]);

/** Claude Code のセッション（ccId）をこのアプリのセッションに連携した（null で解除）。一覧の「連携済み」を合わせる */
export function markHookLinked(sessionId: string, ccId: string | null): void {
  for (const h of recentHooks) {
    if (ccId && h.sessionId === ccId) h.matched = sessionId;
    else if (h.matched === sessionId) h.matched = null;
  }
}
