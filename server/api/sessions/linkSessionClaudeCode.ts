import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { publish } from '@server/lib/liveEvents';
import { listHookCandidates, markHookLinked } from '@server/lib/hookLog';

/**
 * PUT /api/sessions/:id/claude-code — Claude Code のセッションと連携 { claudeCodeSessionId }（フックの session_id）。null で解除。
 * 連携すると、そのセッションの直近の状態から始めて、以降はフックで変わる。別の Claude に連携済みなら 409。
 * 自動で足した未配属の Claude と連携していたら、その Claude は外してこちらに連携し直す
 */
export async function linkSessionClaudeCode(ctx: RouterContext): Promise<void> {
  const id = ctx.params.id;
  const ccId = readJsonBody(ctx)?.claudeCodeSessionId;
  if (ccId !== null && (typeof ccId !== 'string' || !/^[0-9A-Za-z_-]{8,100}$/.test(ccId))) {
    return sendError(ctx, 400, 'Claude Code のセッションを選んでください');
  }
  const other = ccId ? await repo.findSessionByClaudeCodeSessionId(ccId) : null;
  if (other && other.id !== id) {
    const target = await repo.getSession(id);
    if (!target) return sendError(ctx, 404, 'セッションが見つかりません');
    if (other.departmentId !== null || target.departmentId === null) return sendError(ctx, 409, 'この Claude Code のセッションはすでに別の Claude と連携しています');
    await repo.removeUnassignedSession(other.id);
    publish({ type: 'session-removed', sessionId: other.id });
  }
  const candidate = ccId ? listHookCandidates().find((h) => h.claudeCodeSessionId === ccId) : undefined;
  const session = await repo.linkClaudeCode(id, ccId, candidate?.status || 'idle', candidate?.hostSessionId ?? other?.claudeDesktopSessionId ?? null);
  if (!session) return sendError(ctx, 404, 'セッションが見つかりません');
  markHookLinked(session.id, ccId);
  ctx.body = session;
}
