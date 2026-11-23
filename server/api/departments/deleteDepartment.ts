import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { sendError } from '../../lib/http';

/** DELETE /api/departments/:id — 部署の削除。その部署のセッションも消える（Claude Desktop 側は消えない） */
export async function deleteDepartment(ctx: RouterContext): Promise<void> {
  if (!(await repo.deleteDepartment(ctx.params.id))) return sendError(ctx, 404, '部署が見つかりません');
  ctx.status = 204;
}
