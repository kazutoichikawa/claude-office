import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError, sendJson } from '@server/lib/http';
import { validateShelfItem } from '@/domain/rules';

const NOT_FOUND = '資料が見つかりません';

/** GET /api/shelf-items — 全部署の本棚の資料 */
export async function listShelfItems(ctx: RouterContext): Promise<void> {
  ctx.body = await repo.listShelfItems();
}

/** POST /api/shelf-items — 部署の本棚に資料を足す { departmentId, title, url } */
export async function createShelfItem(ctx: RouterContext): Promise<void> {
  const body = readJsonBody(ctx);
  if (typeof body?.departmentId !== 'string') return sendError(ctx, 400, 'departmentId は必須です');
  const check = validateShelfItem(body);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const item = await repo.createShelfItem(body.departmentId, check.value);
  if (!item) return sendError(ctx, 404, '部署が見つかりません');
  sendJson(ctx, 201, item);
}

/** PUT /api/shelf-items/:id — 資料の名前と URL を変える { title, url } */
export async function updateShelfItem(ctx: RouterContext): Promise<void> {
  const check = validateShelfItem(readJsonBody(ctx));
  if (!check.ok) return sendError(ctx, 400, check.error);
  const item = await repo.updateShelfItem(ctx.params.id, check.value);
  if (!item) return sendError(ctx, 404, NOT_FOUND);
  ctx.body = item;
}

/** DELETE /api/shelf-items/:id — 資料を本棚から外す（リンク先は消えない） */
export async function deleteShelfItem(ctx: RouterContext): Promise<void> {
  if (!(await repo.deleteShelfItem(ctx.params.id))) return sendError(ctx, 404, NOT_FOUND);
  ctx.status = 204;
}
