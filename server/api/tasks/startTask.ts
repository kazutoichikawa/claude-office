import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { watchOpened } from '@server/lib/autoLink';
import { sendError } from '@server/lib/http';
import { randomClaudeColor } from '@/domain/rules';
import { newSessionUrl, sessionOpenUrl } from '@/domain/sessionState';
import { isUnsent, targetKind, taskPrompt, taskSessionTitle, type TaskJob, type TaskStart } from '@/domain/taskWork';

/**
 * POST /api/tasks/:id/start — タスクを Claude に頼む。バックログなら手順の具体化、TODO（と、まだ送信していない進行中・レビュー中）なら作業。
 * 担当がいなければ、種別に合うセッション（調査=チャット、作業=Cowork、実装=Code）を発行して紐づける。TODO は進行中になる
 */
export async function startTask(ctx: RouterContext): Promise<void> {
  const found = await repo.getTask(ctx.params.id);
  if (!found) return sendError(ctx, 404, 'タスクが見つかりません');
  if (found.status === 'done') return sendError(ctx, 409, '完了したタスクです');
  const job: TaskJob = found.status === 'backlog' ? 'steps' : 'work';
  const current = found.sessionId ? await repo.getSession(found.sessionId) : null;
  const kind = targetKind(found, current ?? undefined);
  const session =
    // まだ始まっていないセッションは、種別を選び直していれば、その種類に変える
    (current && isUnsent(current) && current.kind !== kind ? await repo.setSessionKind(current.id, kind) : current) ??
    (await repo.createSession({ title: taskSessionTitle(found.title), color: randomClaudeColor(), departmentId: null, kind }));
  const task = await repo.updateTask(found.id, { sessionId: session.id, ...(found.status === 'todo' ? { status: 'doing' as const } : {}) });
  if (!task || task === 'no-parent') return sendError(ctx, 409, 'タスクか担当の Claude が見つかりません。画面を読み込み直してください');

  if (job === 'steps') await repo.markStepsAsked(task.id);

  // 既にあるセッションには、リンクで文章を渡せない。指示は画面がコピーして、貼り付けて送ってもらう
  const token = isUnsent(session) ? await repo.ensureLinkToken(session.id) : undefined;
  if (token) watchOpened(token, kind);
  const openUrl = sessionOpenUrl(session) ?? newSessionUrl(kind, taskPrompt(task, job, { kind, token }));
  ctx.body = { task, session, openUrl } satisfies TaskStart;
}
