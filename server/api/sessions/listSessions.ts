import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';

/** GET /api/sessions — セッション一覧 */
export async function listSessions(ctx: RouterContext): Promise<void> {
  ctx.body = await repo.listSessions();
}
