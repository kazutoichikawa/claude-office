import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { linkUrl } from '@server/lib/linkUrl';
import { parseClaudeUrl } from '@/domain/rules';

/**
 * PUT /api/sessions/:id/claude-session — Claude（chat/cowork）のセッションを紐づけ { url }（https://claude.ai/…）。{ url: null } で解除。
 * 同期で先に足された未配属の Claude の URL なら、その Claude は外してこちらに紐づける
 */
export async function linkSessionClaudeSession(ctx: RouterContext): Promise<void> {
  const id = ctx.params.id;
  const body = readJsonBody(ctx);
  if (body?.url === null) {
    const session = await repo.linkSessionUrl(id, null);
    if (!session) return sendError(ctx, 404, 'セッションが見つかりません');
    ctx.body = session;
    return;
  }
  const check = parseClaudeUrl(body?.url);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const session = await linkUrl(id, check.url);
  if (session === 'not-found') return sendError(ctx, 404, 'セッションが見つかりません');
  if (session === 'taken') return sendError(ctx, 409, 'この URL はすでに別の Claude に紐づいています');
  ctx.body = session;
}
