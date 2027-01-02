import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { publish } from '@server/lib/liveEvents';
import { validateSessionOrder } from '@/domain/sessionOrder';

/** PUT /api/sessions/order — 一覧での並び替え { ids }（同じ部署か、未配属のセッションの ID を、新しい順に） */
export async function reorderSessions(ctx: RouterContext): Promise<void> {
  const check = validateSessionOrder(readJsonBody(ctx)?.ids, await repo.listSessions());
  if (!check.ok) return sendError(ctx, 400, check.error);
  const sessions = await repo.reorderSessions(check.value);
  for (const session of sessions) publish({ type: 'session-updated', session });
  ctx.body = sessions;
}
