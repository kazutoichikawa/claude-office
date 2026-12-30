import type { RouterContext } from '@koa/router';
import { pool } from '@server/db/client';

/** GET /api/health — DB 接続確認 */
export async function getHealth(ctx: RouterContext): Promise<void> {
  const { rows } = await pool.query<{ now: string; db: string }>('SELECT now() AS now, current_database() AS db');
  ctx.body = { ok: true, ...rows[0] };
}
