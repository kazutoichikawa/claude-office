import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { validateFlow } from '../../../src/domain/flow';
import { flowSessionsOf } from './flowSessions';

/** PUT /api/departments/:id/flow — フローを保存 { steps: [{ sessionId, skill, args }], edges: [{ from, to }] } */
export async function saveDepartmentFlow(ctx: RouterContext): Promise<void> {
  const id = ctx.params.id;
  if (!(await repo.departmentExists(id))) return sendError(ctx, 404, '部署が見つかりません');
  const check = validateFlow(readJsonBody(ctx), (await flowSessionsOf(id)).map((s) => s.id));
  if (!check.ok) return sendError(ctx, 400, check.error);
  ctx.body = await repo.saveFlow(id, check.value);
}
