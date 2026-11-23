import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { validateDepartmentOrder } from '../../../src/domain/rules';

/** PUT /api/departments/order — 部署の並び替え { ids }（今ある部署の ID をすべて、新しい順に）。左の列から上・下の区画へ置き直す */
export async function reorderDepartments(ctx: RouterContext): Promise<void> {
  const existing = await repo.listDepartments();
  const check = validateDepartmentOrder(readJsonBody(ctx)?.ids, existing.map((d) => d.id));
  if (!check.ok) return sendError(ctx, 400, check.error);
  ctx.body = await repo.reorderDepartments(check.value);
}
