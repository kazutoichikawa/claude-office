import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { sendError } from '@server/lib/http';

/** DELETE /api/sessions/:id — セッション削除 */
export async function deleteSession(ctx: RouterContext): Promise<void> {
  if (!(await repo.deleteSession(ctx.params.id))) return sendError(ctx, 404, 'not found');
  ctx.status = 204;
}
