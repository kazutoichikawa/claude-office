import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';

/** GET /api/departments/:id/flow/runs — 工程の実行記録（新しい順） */
export async function listDepartmentFlowRuns(ctx: RouterContext): Promise<void> {
  ctx.body = await repo.listFlowRuns(ctx.params.id);
}
