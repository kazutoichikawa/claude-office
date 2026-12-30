import type { RouterContext } from '@koa/router';
import { checkDesktopRemoved } from '@server/lib/desktopRemoved';
import { readJsonBody } from '@server/lib/http';
import { syncDesktop } from '@server/lib/syncDesktop';

/**
 * POST /api/sessions/sync — Claude Desktop の一覧と見比べて、いないセッションを未配属として足す。{ added, listRead } を返す。
 * { opened: true }（オフィスを開いたとき）なら、Claude Desktop で消えたセッションも外す（少し待って確かめるので、結果は SSE で届く）
 */
export async function syncSessions(ctx: RouterContext): Promise<void> {
  ctx.body = await syncDesktop();
  checkDesktopRemoved(readJsonBody(ctx)?.opened === true);
}
