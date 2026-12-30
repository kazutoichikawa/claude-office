import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { publish } from '@server/lib/liveEvents';
import { parseClaudeUrl } from '@/domain/rules';

/**
 * PUT /api/sessions/:id/claude-session — Claude（chat/cowork）のセッションを紐づけ { url }（https://claude.ai/…）。{ url: null } で解除。
 * 同期で先に足された未配属の Claude の URL なら、その Claude は外してこちらに紐づける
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
      // 代わりに外してよいのは、タスクを受け持っていない未配属だけ。紐づける側は、部署の Claude か、タスクのために発行したばかりのもの
      const movable = other.departmentId === null && !(await repo.listSessionTasks(other.id)).length;
      if (!movable || (target.departmentId === null && target.url)) {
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
