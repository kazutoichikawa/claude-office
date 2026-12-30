import type { RouterContext } from '@koa/router';
import { listHookLogs } from '@server/lib/hookLog';

/** GET /api/hooks/recent — 直近に届いたフック（デバッグ用） */
export async function listRecentHooks(ctx: RouterContext): Promise<void> {
  ctx.body = listHookLogs();
}
