import type { RouterContext } from '@koa/router';
import * as repo from '../../repository';
import { readJsonBody, sendError, sendJson } from '../../lib/http';
import type { SessionStatus } from '../../../src/domain/types';
import { CLAUDE_COLORS, parseClaudeUrl, randomClaudeColor, SEATS_PER_DEPARTMENT, validateClaudeName } from '../../../src/domain/rules';

const STATUSES: SessionStatus[] = ['idle', 'processing', 'awaiting_approval', 'awaiting_input'];

/** POST /api/sessions — セッション作成。部署の席（SEATS_PER_DEPARTMENT 席）が埋まっていたら 409 */
export async function createSession(ctx: RouterContext): Promise<void> {
  const body = readJsonBody(ctx);
  if (!body || typeof body.departmentId !== 'string') return sendError(ctx, 400, 'departmentId は必須です');
  const name = validateClaudeName(body.title);
  if (!name.ok) return sendError(ctx, 400, name.error);
  body.title = name.name;
  // 色は指定が候補色ならそれ、なければランダム
  body.color = typeof body.color === 'string' && CLAUDE_COLORS.includes(body.color) ? body.color : randomClaudeColor();
  if (body.url !== undefined && body.url !== null) {
    const check = parseClaudeUrl(body.url);
    if (!check.ok) return sendError(ctx, 400, check.error);
    body.url = check.url;
  }
  if (body.status !== undefined && !STATUSES.includes(body.status)) {
    return sendError(ctx, 400, `status は ${STATUSES.join(' / ')} のいずれか`);
  }
  if (!(await repo.departmentExists(body.departmentId))) return sendError(ctx, 404, '部署が見つかりません');
  if ((await repo.countSessions(body.departmentId)) >= SEATS_PER_DEPARTMENT) {
    return sendError(ctx, 409, `この部署は満席です（${SEATS_PER_DEPARTMENT}席）`);
  }
  sendJson(ctx, 201, await repo.createSession(body));
}
