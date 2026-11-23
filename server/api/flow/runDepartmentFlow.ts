import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { sendError, sendJson } from '../../lib/http';
import { flows } from '../../lib/flowRunner';
import { startNodes } from '../../../src/domain/flow';

/** POST /api/departments/:id/flow/run — フローを実行（入ってくる矢印の無い工程をすべて始める） */
export async function runDepartmentFlow(ctx: RouterContext): Promise<void> {
  const flow = await repo.getFlow(ctx.params.id);
  const starts = startNodes(flow.steps.map((s) => s.sessionId), flow.edges);
  if (!starts.length) return sendError(ctx, 400, 'スキルを決めたセッションがありません');
  for (const sessionId of starts) void flows.dispatch({ sessionId, trigger: 'manual', parentRunId: null });
  sendJson(ctx, 202, { started: starts });
}
