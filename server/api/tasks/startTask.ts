import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { watchOpened } from '@server/lib/autoLink';
import { readJsonBody, sendError } from '@server/lib/http';
import { randomClaudeColor } from '@/domain/rules';
import { newSessionUrl, sessionOpenUrl } from '@/domain/sessionState';
import { isUnsent, targetKind, taskPrompt, taskSessionTitle, type TaskJob, type TaskStart } from '@/domain/taskWork';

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
  const kind = targetKind(found, current ?? undefined);
  const session =
    // まだ始まっていないセッションは、種別を選び直していれば、その種類に変える
    (current && isUnsent(current) && current.kind !== kind ? await repo.setSessionKind(current.id, kind) : current) ??
    (await repo.createSession({ title: taskSessionTitle(found.title), color: randomClaudeColor(), departmentId: null, kind }));
  const updated = await repo.updateTask(found.id, { sessionId: session.id, ...(job === 'steps' ? { status: 'todo' as const } : found.status === 'todo' ? { status: 'doing' as const } : {}) });
  const task = job === 'steps' && updated && updated !== 'no-parent' ? await repo.markStepsAsked(found.id) : updated;
  if (!task || task === 'no-parent') return sendError(ctx, 409, 'タスクか担当の Claude が見つかりません。画面を読み込み直してください');

  // 既にあるセッションには、リンクで文章を渡せない。指示は画面がコピーして、貼り付けて送ってもらう
  const token = isUnsent(session) ? await repo.ensureLinkToken(session.id) : undefined;
  if (token) watchOpened(token, kind);
  const openUrl = sessionOpenUrl(session) ?? newSessionUrl(kind, taskPrompt(task, job, { kind, token }));
  ctx.body = { task, session, openUrl } satisfies TaskStart;
}
