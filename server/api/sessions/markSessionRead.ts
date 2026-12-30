import type { RouterContext } from '@koa/router';
import { markRead } from '@server/lib/unread';
import * as repo from '@server/repository';
import { sendError } from '@server/lib/http';

/** POST /api/sessions/:id/read — このアプリから開いたセッションを、読んだことにする */
export async function markSessionRead(ctx: RouterContext): Promise<void> {
  if (!(await repo.getSession(ctx.params.id))) return sendError(ctx, 404, 'セッションが見つかりません');
  await markRead(ctx.params.id);
  ctx.status = 204;
}
