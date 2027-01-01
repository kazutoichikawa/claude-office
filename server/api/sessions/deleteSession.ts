import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { sendError } from '@server/lib/http';
import { publish } from '@server/lib/liveEvents';

/** DELETE /api/sessions/:id — セッション削除 */
export async function deleteSession(ctx: RouterContext): Promise<void> {
  if (!(await repo.deleteSession(ctx.params.id))) return sendError(ctx, 404, 'not found');
  // title を付けると、画面は「Claude Desktop で消えた」と知らせるので、付けない
  publish({ type: 'session-removed', sessionId: ctx.params.id });
  ctx.status = 204;
}
