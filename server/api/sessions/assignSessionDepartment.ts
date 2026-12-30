import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { publish } from '../../lib/liveEvents';
import { SEATS_PER_DEPARTMENT } from '../../../src/domain/rules';

/**
 * PUT /api/sessions/:id/department — セッションを部署に入れる・別の部署へ移す { departmentId }。
 * 満席・すでにその部署にいる・フローでつながっている（矢印は部署の中だけのもの）・フローの実行中なら 409
 */
export async function assignSessionDepartment(ctx: RouterContext): Promise<void> {
  const departmentId = readJsonBody(ctx)?.departmentId;
  if (typeof departmentId !== 'string') return sendError(ctx, 400, '部署を選んでください');
  const current = await repo.getSession(ctx.params.id);
  if (!current) return sendError(ctx, 404, 'セッションが見つかりません');
  if (current.departmentId === departmentId) return sendError(ctx, 409, 'このセッションはすでにその部署にいます');
  if (!(await repo.departmentExists(departmentId))) return sendError(ctx, 404, '部署が見つかりません');
  if ((await repo.countSessions(departmentId)) >= SEATS_PER_DEPARTMENT) {
    return sendError(ctx, 409, `この部署は満席です（${SEATS_PER_DEPARTMENT}席）`);
  }
  if (await repo.hasFlowEdges(current.id)) {
    return sendError(ctx, 409, `「${current.title}」は部署のフローでつながっているので移せません。先にフローの矢印を外してください`);
  }
  if (await repo.latestOpenRun(current.id)) {
    return sendError(ctx, 409, `「${current.title}」はフローの実行中か承認待ちなので移せません`);
  }
  const session = await repo.assignDepartment(current.id, departmentId);
  if (!session) return sendError(ctx, 404, 'セッションが見つかりません');
  publish({ type: 'session-updated', session });
  ctx.body = session;
}
