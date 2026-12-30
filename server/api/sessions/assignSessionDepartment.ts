import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { publish } from '@server/lib/liveEvents';
import { SEATS_PER_DEPARTMENT } from '@/domain/rules';
import { isUnsent } from '@/domain/taskWork';

/**
 * PUT /api/sessions/:id/department — セッションを部署に入れる・別の部署へ移す { departmentId }。null なら部署から外して未配属にする。
 * 満席・すでにその部署にいる・フローでつながっている（矢印は部署の中だけのもの）・フローの実行中なら 409
 */
export async function assignSessionDepartment(ctx: RouterContext): Promise<void> {
  const departmentId = readJsonBody(ctx)?.departmentId;
  if (typeof departmentId !== 'string' && departmentId !== null) return sendError(ctx, 400, '部署を選んでください');
  const current = await repo.getSession(ctx.params.id);
  if (!current) return sendError(ctx, 404, 'セッションが見つかりません');
  if (current.departmentId === departmentId) return sendError(ctx, 409, departmentId ? 'このセッションはすでにその部署にいます' : 'このセッションは部署に入っていません');
  if (departmentId !== null) {
    if (!(await repo.departmentExists(departmentId))) return sendError(ctx, 404, '部署が見つかりません');
    if ((await repo.countSessions(departmentId)) >= SEATS_PER_DEPARTMENT) {
      return sendError(ctx, 409, `この部署は満席です（${SEATS_PER_DEPARTMENT}席）`);
    }
  } else if (isUnsent(current) && !(await repo.listSessionTasks(current.id)).length) {
    // 未配属の Claude には、セッションを始める画面が無い（部署のプロジェクトか、タスクから始める）
    return sendError(ctx, 409, `「${current.title}」はまだセッションが始まっていないので、部署から外せません`);
  }
  if (await repo.hasFlowEdges(current.id)) {
    return sendError(ctx, 409, `「${current.title}」は部署のフローでつながっているので動かせません。先にフローの矢印を外してください`);
  }
  if (await repo.latestOpenRun(current.id)) {
    return sendError(ctx, 409, `「${current.title}」はフローの実行中か承認待ちなので動かせません`);
  }
  const session = await repo.assignDepartment(current.id, departmentId);
  if (!session) return sendError(ctx, 404, 'セッションが見つかりません');
  publish({ type: 'session-updated', session });
  ctx.body = session;
}
