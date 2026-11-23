import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError } from '../../lib/http';
import { parseClaudeUrl } from '../../../src/domain/rules';

/** PUT /api/departments/:id/claude-project — Claude プロジェクトの紐づけ { url }（https://claude.ai/…）。{ url: null } で解除 */
export async function linkDepartmentClaudeProject(ctx: RouterContext): Promise<void> {
  const id = ctx.params.id;
  const body = readJsonBody(ctx);
  let url: string | null = null;
  if (body?.url !== null) {
    const check = parseClaudeUrl(body?.url);
    if (!check.ok) return sendError(ctx, 400, check.error);
    const other = await repo.findDepartmentByClaudeProject(check.url);
    if (other && other.id !== id) {
      return sendError(ctx, 409, `このプロジェクトはすでに「${other.name}」に紐づいています`);
    }
    url = check.url;
  }
  const dept = await repo.linkClaudeProject(id, url);
  if (!dept) return sendError(ctx, 404, '部署が見つかりません');
  ctx.body = dept;
}
