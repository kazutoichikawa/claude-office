import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { sendError } from '@server/lib/http';
import { sessionFor, startUrl } from '@server/lib/startSession';
import type { TaskJob, TaskStart } from '@/domain/taskWork';

/**
 * POST /api/tasks/:id/start — タスクを Claude に頼む。バックログなら手順の具体化、TODO（と、まだ送信していない進行中・レビュー中）なら作業。
 * 担当がいなければ、種別に合うセッション（調査=チャット、作業=Cowork、実装=Code）を発行して紐づける。TODO は進行中になる
 */
export async function startTask(ctx: RouterContext): Promise<void> {
  const found = await repo.getTask(ctx.params.id);
  if (!found) return sendError(ctx, 404, 'タスクが見つかりません');
  if (found.status === 'done') return sendError(ctx, 409, '完了したタスクです');
  const job: TaskJob = found.status === 'backlog' ? 'steps' : 'work';
  const session = await sessionFor(found);
  const task = await repo.updateTask(found.id, { sessionId: session.id, ...(found.status === 'todo' ? { status: 'doing' as const } : {}) });
  if (!task || task === 'no-parent') return sendError(ctx, 409, 'タスクか担当の Claude が見つかりません。画面を読み込み直してください');
  if (job === 'steps') await repo.markStepsAsked(task.id);
  ctx.body = { task, session, openUrl: await startUrl(task, session, job) } satisfies TaskStart;
}
