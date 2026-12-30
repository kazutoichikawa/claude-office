import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { publish } from '../../lib/liveEvents';
import { parseClaudeUrl } from '../../../src/domain/rules';

/**
 * PUT /api/sessions/:id/claude-session — Claude（chat/cowork）のセッションを紐づけ { url }（https://claude.ai/…）。{ url: null } で解除。
 * 同期で先に足された未紐づけの Claude の URL なら、その Claude は外してこちらに紐づける
 */
export async function linkSessionClaudeSession(ctx: RouterContext): Promise<void> {
  const id = ctx.params.id;
  const body = readJsonBody(ctx);
  let url: string | null = null;
  if (body?.url !== null) {
    const check = parseClaudeUrl(body?.url);
    if (!check.ok) return sendError(ctx, 400, check.error);
    const other = await repo.findSessionByUrl(check.url);
    if (other && other.id !== id) {
      const target = await repo.getSession(id);
      if (!target) return sendError(ctx, 404, 'セッションが見つかりません');
      if (other.departmentId !== null || target.departmentId === null) {
        return sendError(ctx, 409, 'この URL はすでに別の Claude に紐づいています');
      }
      await repo.removeUnassignedSession(other.id);
      publish({ type: 'session-removed', sessionId: other.id });
    }
    url = check.url;
  }
  const session = await repo.linkSessionUrl(id, url);
  if (!session) return sendError(ctx, 404, 'セッションが見つかりません');
  ctx.body = session;
}
