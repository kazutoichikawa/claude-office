import type { RouterContext } from '@koa/router';
import { sqlite } from '@server/db/client';

/** GET /api/health — DB の確認（テーブルがまだ無ければ 500） */
export async function getHealth(ctx: RouterContext): Promise<void> {
  sqlite.prepare('SELECT 1 FROM departments LIMIT 1').get();
  ctx.body = { ok: true };
}
