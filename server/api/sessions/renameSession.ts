import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { validateClaudeName } from '../../../src/domain/rules';

/** PATCH /api/sessions/:id — Claude の名前の変更 { title } */
export async function renameSession(ctx: RouterContext): Promise<void> {
  const body = readJsonBody(ctx);
  const name = validateClaudeName(body?.title);
  if (!name.ok) return sendError(ctx, 400, name.error);
  const session = await repo.renameSession(ctx.params.id, name.name);
  if (!session) return sendError(ctx, 404, 'セッションが見つかりません');
  ctx.body = session;
}
