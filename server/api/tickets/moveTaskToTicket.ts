import type { RouterContext } from '@koa/router';
import * as repo from '@server/repository';
import { tryMove } from '@server/api/tickets/startTicket';
import { sendError } from '@server/lib/http';
import { createIssue, JiraError } from '@server/lib/jiraClient';
import { connection, ticketOf } from '@server/lib/ticketAccess';
import { inTurn, refresh } from '@server/lib/ticketSync';
import { taskDescription, type TicketConnection } from '@/domain/ticket';
import type { Task } from '@/domain/types';

/** チケットを作る。作成画面に日付の項目が無いスペースでは、日付を付けずに作る（期間は説明文にも書いてある） */
async function create(c: TicketConnection, task: Task): Promise<{ id: string; key: string; dated: boolean }> {
  const base = {
    project: { id: c.spaceId },
    issuetype: { id: c.issueTypeId },
    summary: task.title,
    description: taskDescription(task),
    assignee: { accountId: c.accountId },
  };
  const dates: Record<string, unknown> = task.endDate ? { duedate: task.endDate, ...(c.startDateFieldId ? { [c.startDateFieldId]: task.startDate } : {}) } : {};
  try {
    return { ...(await createIssue(c, { ...base, ...dates })), dated: true };
  } catch (e) {
    const onlyDates = e instanceof JiraError && e.jiraStatus === 400 && e.fields.length > 0 && e.fields.every((f) => f in dates);
    if (!onlyDates) throw e;
    return { ...(await createIssue(c, base)), dated: false };
  }
}

/** POST /api/tasks/:id/move-to-ticket — タスクを Jira に移す。チケットを作れたら、タスクは紐付けに置き換わる → { ticket, key, dated } */
export async function moveTaskToTicket(ctx: RouterContext): Promise<void> {
  // 順番に行うので、続けて押されても2つめは「見つかりません」になる
  await inTurn(async () => {
    const c = await connection();
    const task = await repo.getTask(ctx.params.id);
    if (!task) return sendError(ctx, 404, 'タスクが見つかりません');
    if (task.status === 'done') return sendError(ctx, 409, '完了したタスクは移せません');
    const { dated, ...issue } = await create(c, task);
    let linkId: string;
    try {
      linkId = (await repo.replaceTaskWithLink(task.id, issue)).id;
    } catch (e) {
      console.error('[tickets] 作ったチケットを紐付けられませんでした', issue.key, e);
      throw new JiraError(`Jira に ${issue.key} を作りましたが、このアプリのタスクを置き換えられませんでした。もう一度移すと二重になるので、タスクを手で削除してください`, 500, 0);
    }
    // 進めていたタスクは、チケットも進行中にする
    if (task.status === 'doing' || task.status === 'review') await tryMove(c, issue.id, 'doing');
    await refresh(issue.id);
    ctx.body = { ticket: await ticketOf(linkId), key: issue.key, dated };
  });
}
