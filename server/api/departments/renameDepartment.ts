import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { validateDepartmentName } from '../../../src/domain/rules';

/** PATCH /api/departments/:id — 部署名の変更 { name } */
export async function renameDepartment(ctx: RouterContext): Promise<void> {
  const body = readJsonBody(ctx);
  const check = validateDepartmentName(body?.name);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const dept = await repo.renameDepartment(ctx.params.id, check.name);
  if (!dept) return sendError(ctx, 404, '部署が見つかりません');
  ctx.body = dept;
}
