import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { linkTaskUrl } from '@server/lib/linkTaskUrl';
import { publish } from '@server/lib/liveEvents';
import { parseClaudeUrl } from '@/domain/rules';
import { kindOfUrl, type TaskLink } from '@/domain/taskWork';

/** PUT /api/tasks/:id/claude-session — タスクの担当に、すでにあるセッションを紐づける { url }。担当がいなければ作り、種別は URL の種類に合わせる */
export async function linkTaskSession(ctx: RouterContext): Promise<void> {
  const check = parseClaudeUrl(readJsonBody(ctx)?.url);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const found = await repo.getTask(ctx.params.id);
  if (!found) return sendError(ctx, 404, 'タスクが見つかりません');
  const session = await linkTaskUrl(found, check.url);
  if (typeof session === 'string') return sendError(ctx, 409, session);
  const task = await repo.updateTask(found.id, { sessionId: session.id, kind: kindOfUrl(check.url) ?? found.kind });
  if (!task || task === 'no-parent') return sendError(ctx, 409, 'タスクか担当の Claude が見つかりません。画面を読み込み直してください');
  publish({ type: 'task-changed', task });
  ctx.body = { task, session } satisfies TaskLink;
}
