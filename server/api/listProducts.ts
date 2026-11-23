import type { RouterContext } from '@koa/router';
import * as repo from '../repository';

/** GET /api/products — プロダクト一覧 */
export async function listProducts(ctx: RouterContext): Promise<void> {
  ctx.body = await repo.listProducts();
}
