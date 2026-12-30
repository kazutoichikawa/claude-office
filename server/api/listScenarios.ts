import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';

/** GET /api/scenarios — 台本 */
export async function listScenarios(ctx: RouterContext): Promise<void> {
  ctx.body = await repo.listScenarios();
}
