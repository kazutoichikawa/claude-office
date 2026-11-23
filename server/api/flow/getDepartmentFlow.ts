import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { flows } from '../../lib/flowRunner';
import { ntfyConfigured } from '../../notify';
import { stepMode } from '../../../src/domain/flow';
import { flowSessionsOf } from './flowSessions';

/**
 * GET /api/departments/:id/flow — 部署のフロー。
 * eligible はフローに入れられるセッション、modes は自動（Code）か承認か、webhooks は各工程の Webhook の URL、notify は通知の設定の有無
 */
export async function getDepartmentFlow(ctx: RouterContext): Promise<void> {
  const id = ctx.params.id;
  const [flow, eligible] = await Promise.all([repo.getFlow(id), flowSessionsOf(id)]);
  ctx.body = {
    ...flow,
    eligible: eligible.map((s) => s.id),
    modes: Object.fromEntries(eligible.map((s) => [s.id, stepMode(s)])),
    webhooks: Object.fromEntries(
      flow.steps.flatMap((st) => (st.webhookToken ? [[st.sessionId, flows.webhookUrl(st.webhookToken)]] : [])),
    ),
    notify: ntfyConfigured(),
  };
}
