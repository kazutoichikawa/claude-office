import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { listHookCandidates, markHookLinked } from '../../lib/hookLog';

/**
 * PUT /api/sessions/:id/claude-code — Claude Code のセッションと連携 { claudeCodeSessionId }（フックの session_id）。null で解除。
 * 連携すると、そのセッションの直近の状態から始めて、以降はフックで変わる。別の Claude に連携済みなら 409
 */
export async function linkSessionClaudeCode(ctx: RouterContext): Promise<void> {
  const id = ctx.params.id;
  const ccId = readJsonBody(ctx)?.claudeCodeSessionId;
  if (ccId !== null && (typeof ccId !== 'string' || !/^[0-9A-Za-z_-]{8,100}$/.test(ccId))) {
    return sendError(ctx, 400, 'Claude Code のセッションを選んでください');
  }
  if (ccId) {
    const other = await repo.findSessionByClaudeCodeSessionId(ccId);
    if (other && other.id !== id) return sendError(ctx, 409, 'この Claude Code のセッションはすでに別の Claude と連携しています');
  }
  const candidate = ccId ? listHookCandidates().find((h) => h.claudeCodeSessionId === ccId) : undefined;
  const session = await repo.linkClaudeCode(id, ccId, candidate?.status || 'idle', candidate?.hostSessionId ?? null);
  if (!session) return sendError(ctx, 404, 'セッションが見つかりません');
  markHookLinked(session.id, ccId);
  ctx.body = session;
}
