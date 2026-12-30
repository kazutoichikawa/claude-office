import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { flows } from '@server/lib/flowRunner';
import { flowSessionsOf } from '@server/api/flow/flowSessions';

/**
 * GET /api/departments/:id/flow — 部署のフロー。
 * eligible はフローに入れられるセッション、webhooks は各工程の Webhook の URL
 */
export async function getDepartmentFlow(ctx: RouterContext): Promise<void> {
  const id = ctx.params.id;
  const [flow, eligible] = await Promise.all([repo.getFlow(id), flowSessionsOf(id)]);
  ctx.body = {
    ...flow,
    eligible: eligible.map((s) => s.id),
    webhooks: Object.fromEntries(
      flow.steps.flatMap((st) => (st.webhookToken ? [[st.sessionId, flows.webhookUrl(st.webhookToken)]] : [])),
    ),
  };
}
