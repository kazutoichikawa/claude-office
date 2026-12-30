import type { RouterContext } from '@koa/router';
import { syncDesktop } from '../../lib/syncDesktop';

/** POST /api/sessions/sync — Claude Desktop の一覧と見比べて、いないセッションを未紐づけとして足す。{ added, listRead } を返す */
export async function syncSessions(ctx: RouterContext): Promise<void> {
  ctx.body = await syncDesktop();
}
