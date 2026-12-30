import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { publish } from '../../lib/liveEvents';
import { SEATS_PER_DEPARTMENT } from '../../../src/domain/rules';

/** PUT /api/sessions/:id/department — 未紐づけのセッションを部署に入れる { departmentId }。満席・すでに部署にいるなら 409 */
export async function assignSessionDepartment(ctx: RouterContext): Promise<void> {
  const departmentId = readJsonBody(ctx)?.departmentId;
  if (typeof departmentId !== 'string') return sendError(ctx, 400, '部署を選んでください');
  if (!(await repo.getSession(ctx.params.id))) return sendError(ctx, 404, 'セッションが見つかりません');
  if (!(await repo.departmentExists(departmentId))) return sendError(ctx, 404, '部署が見つかりません');
  if ((await repo.countSessions(departmentId)) >= SEATS_PER_DEPARTMENT) {
    return sendError(ctx, 409, `この部署は満席です（${SEATS_PER_DEPARTMENT}席）`);
  }
  const session = await repo.assignDepartment(ctx.params.id, departmentId);
  if (!session) return sendError(ctx, 409, 'このセッションはすでに部署に入っています');
  publish({ type: 'session-updated', session });
  ctx.body = session;
}
