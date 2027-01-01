import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { readJsonBody, sendError, sendJson } from '@server/lib/http';
import { publish } from '@server/lib/liveEvents';
import { removeTaskFolder } from '@server/lib/taskFiles';
import type { TaskInput, TaskStatus } from '@/domain/types';
import { TASK_STATUSES, validateTaskInput } from '@/domain/taskPlan';
import { isUnsent, stepsPasted } from '@/domain/taskWork';

const NO_PARENT = '担当の Claude が見つかりません。画面を読み込み直してください';

/** GET /api/tasks — タスク一覧（作った順） */
export async function listTasks(ctx: RouterContext): Promise<void> {
  ctx.body = await repo.listTasks();
}

/** POST /api/tasks — タスクの作成 { title, kind, status?, startDate?, endDate?, refUrl?, meeting?, minutes?, steps?, sessionId? } */
export async function createTask(ctx: RouterContext): Promise<void> {
  const check = validateTaskInput(readJsonBody(ctx), false);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const res = await repo.createTask(check.value as TaskInput);
  if (res === 'no-parent') return sendError(ctx, 409, NO_PARENT);
  // 外（Claude の MCP）から作られたものも、開いている画面にすぐ出す
  publish({ type: 'task-changed', task: res });
  sendJson(ctx, 201, res);
}

/** PATCH /api/tasks/:id — タスクの編集（送った項目だけ更新。期間は開始日と終了日をそろえて送る） */
export async function updateTask(ctx: RouterContext): Promise<void> {
  const check = validateTaskInput(readJsonBody(ctx), true);
  if (!check.ok) return sendError(ctx, 400, check.error);
  const before = check.value.steps ? await repo.getTask(ctx.params.id) : null;
  const res = await repo.updateTask(ctx.params.id, check.value);
  if (res === 'no-parent') return sendError(ctx, 409, NO_PARENT);
  if (!res) return sendError(ctx, 404, 'タスクが見つかりません');
  // 待っていた手順が貼り付けられたら、できたことにする
  const session = before?.sessionId ? await repo.getSession(before.sessionId) : null;
  const ready = before && session && stepsPasted(before, check.value, session) ? await repo.finishSteps(res.id, res.steps) : null;
  publish(ready ? { type: 'task-updated', task: ready } : { type: 'task-changed', task: res });
  ctx.body = ready ?? res;
}

/** PUT /api/tasks/:id/status — ステータスだけを変える { status }。鍵なしで使える（Claude の MCP）ので、ほかの項目は受け取らない */
export async function setTaskStatus(ctx: RouterContext): Promise<void> {
  const status = readJsonBody(ctx)?.status;
  if (!TASK_STATUSES.includes(status as TaskStatus)) return sendError(ctx, 400, `status は ${TASK_STATUSES.join(' / ')} のいずれか`);
  const task = await repo.updateTask(ctx.params.id, { status: status as TaskStatus });
  if (!task || task === 'no-parent') return sendError(ctx, 404, 'タスクが見つかりません');
  publish({ type: 'task-changed', task });
  ctx.body = task;
}

/** DELETE /api/tasks/:id — タスクの削除。参照資料と、このタスクのために発行して、まだ送信していないセッションも一緒に消す */
export async function deleteTask(ctx: RouterContext): Promise<void> {
  const task = await repo.deleteTask(ctx.params.id);
  if (!task) return sendError(ctx, 404, 'タスクが見つかりません');
  await removeTaskFolder(task.id);
  const session = task.sessionId ? await repo.getSession(task.sessionId) : null;
  if (session && session.departmentId === null && isUnsent(session) && !(await repo.hasWork(session.id))) {
    await repo.removeUnassignedSession(session.id);
    publish({ type: 'session-removed', sessionId: session.id });
  }
  ctx.status = 204;
}
