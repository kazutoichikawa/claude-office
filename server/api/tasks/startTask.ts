import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError } from '@server/lib/http';
import { sessionFor, startUrl } from '@server/lib/startSession';
import { isUnsent, type TaskJob, type TaskStart } from '@/domain/taskWork';

/**
 * POST /api/tasks/:id/start — タスクを Claude に頼む { job? }。steps=手順の具体化（TODO か、セッションが紐づいていないタスク。TODO に戻る）/ work=作業。省略すると、TODO で手順がまだなら steps。
 * 担当がいなければ、種別に合うセッション（調査=チャット、作業=Cowork、実装=Code）を発行して紐づける。作業なら、TODO は進行中になる
 */
export async function startTask(ctx: RouterContext): Promise<void> {
  const found = await repo.getTask(ctx.params.id);
  if (!found) return sendError(ctx, 404, 'タスクが見つかりません');
  if (found.status === 'done') return sendError(ctx, 409, '完了したタスクです');
  const asked = readJsonBody(ctx)?.job;
  const job: TaskJob = asked === 'steps' || asked === 'work' ? asked : found.status === 'todo' && found.stepsState !== 'ready' ? 'steps' : 'work';
  const current = found.sessionId ? await repo.getSession(found.sessionId) : null;
  if (job === 'steps' && found.status !== 'todo' && current && !isUnsent(current)) return sendError(ctx, 409, 'セッションが始まっているので、手順を作り直せません');
  const session = await sessionFor(found);
  const updated = await repo.updateTask(found.id, { sessionId: session.id, ...(job === 'steps' ? { status: 'todo' as const } : found.status === 'todo' ? { status: 'doing' as const } : {}) });
  const task = job === 'steps' && updated && updated !== 'no-parent' ? await repo.markStepsAsked(found.id) : updated;
  if (!task || task === 'no-parent') return sendError(ctx, 409, 'タスクか担当の Claude が見つかりません。画面を読み込み直してください');
  ctx.body = { task, session, openUrl: await startUrl(task, session, job) } satisfies TaskStart;
}
