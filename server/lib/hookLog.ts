import type { SessionStatus } from '../../src/domain/types';
import type { HookInput } from '../../src/domain/sessionState';

/** 直近に届いたフック（デバッグ用。GET /api/hooks/recent で見る） */
export type HookLog = {
  at: string;
  event: unknown;
  notificationType?: unknown;
  sessionId: unknown;
  cwd?: unknown;
  status: SessionStatus | null;
  matched: string | null;
};

const MAX_LOGS = 100;
const recentHooks: HookLog[] = [];

export function logHook(h: (HookInput & { cwd?: unknown }) | null, status: SessionStatus | null, matched: string | null): void {
  recentHooks.unshift({
    at: new Date().toISOString(),
    event: h?.hook_event_name,
    notificationType: h?.notification_type,
    sessionId: h?.session_id,
    cwd: h?.cwd,
    status,
    matched,
  });
  recentHooks.length = Math.min(recentHooks.length, MAX_LOGS);
}

export const listHookLogs = (): readonly HookLog[] => recentHooks;
