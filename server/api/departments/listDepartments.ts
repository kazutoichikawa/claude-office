import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';

/** GET /api/departments — 部署一覧 */
export async function listDepartments(ctx: RouterContext): Promise<void> {
  ctx.body = await repo.listDepartments();
}
