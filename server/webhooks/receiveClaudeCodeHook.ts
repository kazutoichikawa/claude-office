import type { RouterContext } from '@koa/router';
import * as repo from '../repository';
import { readJsonBody, sendJson } from '../lib/http';
import { logHook } from '../lib/hookLog';
import { publish } from '../lib/liveEvents';
import { stateFromHook, type HookInput } from '../../src/domain/sessionState';

/**
 * POST /api/hooks — Claude Code のフックの受け口。フックの JSON（標準入力の中身）をそのまま POST する。
 * 対象のセッションは ?session=<このアプリのセッション ID>、無ければフックの session_id を URL に含むセッション。
 * フックを止めないよう、対象が無くても 202 を返す。
 */
export async function receiveClaudeCodeHook(ctx: RouterContext): Promise<void> {
  const h = readJsonBody(ctx) as (HookInput & { cwd?: unknown }) | null;
  const status = h ? stateFromHook(h) : null;
  if (!h || !status) {
    logHook(h, status, null);
    return sendJson(ctx, 202, { matched: null, status: null });
  }
  const explicit = typeof ctx.query.session === 'string' ? ctx.query.session : undefined;
  const session = explicit
    ? await repo.getSession(explicit)
    : typeof h.session_id === 'string'
      ? await repo.findSessionByClaudeSessionId(h.session_id)
      : null;
  logHook(h, status, session?.id ?? null);
  if (!session) return sendJson(ctx, 202, { matched: null, status });
  await repo.setSessionStatus(session.id, status);
  if (session.status !== status || !session.claudeCodeConnected) {
    publish({ type: 'session-status', sessionId: session.id, status });
  }
  sendJson(ctx, 202, { matched: session.id, status });
}
